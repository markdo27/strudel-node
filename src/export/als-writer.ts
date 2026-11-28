// SPDX-License-Identifier: AGPL-3.0-or-later
import { gzipSync, strToU8 } from 'fflate';
import { LIVE12_AUDIO_TRACK_XML, LIVE12_BASE_XML } from './als-template';
import type { StageMarker } from './midi-writer';

export interface AlsStemEntry {
  trackName: string; relativePath: string; fileSize: number; frames: number; muted?: boolean;
}
export interface AlsOptions {
  trackName: string; bpm: number; sampleRate: number; totalBeats: number; stems: AlsStemEntry[]; locators: StageMarker[];
}

export function sanitizeFileSlug(value: string): string {
  const ascii = value.replace(/Đ/g, 'D').replace(/đ/g, 'd').normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
  return ascii.replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 90) || 'Untitled';
}
export function escapeXml(value: string): string {
  return value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}
const globalIdTag = (tag: string) => tag.endsWith('Target') || tag === 'Pointee' || tag.startsWith('ControllerTargets.');
function valueAt(root: Element, selector: string, value: string | number): void {
  const target = root.querySelector(selector);
  if (!target) throw new Error(`Live template is missing ${selector}.`);
  target.setAttribute('Value', String(value).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, ''));
}
function xmlClip(stem: AlsStemEntry, options: AlsOptions): string {
  const beats = options.totalBeats, frames = stem.frames, seconds = frames / options.sampleRate;
  const path = escapeXml(stem.relativePath), name = escapeXml(stem.trackName);
  return `<AudioClip Id="0" Time="0">
<LomId Value="0" /><LomIdView Value="0" /><CurrentStart Value="0" /><CurrentEnd Value="${beats}" />
<Loop><LoopStart Value="0" /><LoopEnd Value="${beats}" /><StartRelative Value="0" /><LoopOn Value="false" /><OutMarker Value="${beats}" /><HiddenLoopStart Value="0" /><HiddenLoopEnd Value="${beats}" /></Loop>
<Name Value="${name}" /><Annotation Value="" /><Color Value="14" /><LaunchMode Value="0" /><LaunchQuantisation Value="0" />
<TimeSignature><TimeSignatures><RemoteableTimeSignature Id="0"><Numerator Value="4" /><Denominator Value="4" /><Time Value="0" /></RemoteableTimeSignature></TimeSignatures></TimeSignature>
<Envelopes><Envelopes /></Envelopes><ScrollerTimePreserver><LeftTime Value="0" /><RightTime Value="${beats}" /></ScrollerTimePreserver>
<TimeSelection><AnchorTime Value="0" /><OtherTime Value="0" /></TimeSelection><Legato Value="false" /><Ram Value="false" /><GrooveSettings><GrooveId Value="-1" /></GrooveSettings><Disabled Value="false" /><VelocityAmount Value="0" />
<FollowAction><FollowTime Value="4" /><IsLinked Value="true" /><LoopIterations Value="1" /><FollowActionA Value="4" /><FollowActionB Value="0" /><FollowChanceA Value="100" /><FollowChanceB Value="0" /><JumpIndexA Value="1" /><JumpIndexB Value="1" /><FollowActionEnabled Value="false" /></FollowAction>
<Grid><FixedNumerator Value="1" /><FixedDenominator Value="16" /><GridIntervalPixel Value="20" /><Ntoles Value="2" /><SnapToGrid Value="true" /><Fixed Value="false" /></Grid>
<FreezeStart Value="0" /><FreezeEnd Value="0" /><IsWarped Value="false" /><TakeId Value="0" />
<SampleRef><FileRef><RelativePathType Value="3" /><RelativePath Value="${path}" /><Path Value="" /><Type Value="1" /><LivePackName Value="" /><LivePackId Value="" /><OriginalFileSize Value="${stem.fileSize}" /><OriginalCrc Value="0" /></FileRef>
<LastModDate Value="0" /><SourceContext /><SampleUsageHint Value="0" /><DefaultDuration Value="${frames}" /><DefaultSampleRate Value="${options.sampleRate}" /></SampleRef>
<Onsets><UserOnsets /><HasUserOnsets Value="false" /></Onsets><WarpMode Value="0" /><GranularityTones Value="30" /><GranularityTexture Value="65" /><FluctuationTexture Value="25" /><TransientResolution Value="6" /><TransientLoopMode Value="2" /><TransientEnvelope Value="100" /><ComplexProFormants Value="100" /><ComplexProEnvelope Value="128" />
<Sync Value="true" /><HiQ Value="true" /><Fade Value="false" /><Fades><FadeInLength Value="0" /><FadeOutLength Value="0" /><ClipFadesAreInitialized Value="true" /><CrossfadeInState Value="0" /><FadeInCurveSkew Value="0" /><FadeInCurveSlope Value="0" /><FadeOutCurveSkew Value="0" /><FadeOutCurveSlope Value="0" /><IsDefaultFadeIn Value="false" /><IsDefaultFadeOut Value="false" /></Fades>
<PitchCoarse Value="0" /><PitchFine Value="0" /><SampleVolume Value="1" /><WarpMarkers><WarpMarker Id="0" SecTime="0" BeatTime="0" /><WarpMarker Id="1" SecTime="${seconds}" BeatTime="${beats}" /></WarpMarkers><SavedWarpMarkersForStretched /><MarkersGenerated Value="false" /><IsSongTempoLeader Value="false" />
</AudioClip>`;
}

/** Factory-derived Live 12 set with audio Arrangement clips; the reference master starts muted. */
export async function buildAbletonLive12Als(options: AlsOptions): Promise<Uint8Array> {
  if (!Number.isFinite(options.bpm) || options.bpm < 40 || options.bpm > 240 || !Number.isFinite(options.totalBeats) || options.totalBeats < 0) throw new Error('Invalid project timing.');
  const parser = new DOMParser();
  const xml = parser.parseFromString(LIVE12_BASE_XML, 'application/xml');
  const live = xml.querySelector('LiveSet')!, tracks = live.querySelector('Tracks')!;
  let nextId = Number(live.querySelector('NextPointeeId')!.getAttribute('Value')) + 1;
  const trackTemplate = parser.parseFromString(LIVE12_AUDIO_TRACK_XML, 'application/xml').documentElement;
  for (let index = 0; index < options.stems.length; index++) {
    const stem = options.stems[index];
    if (!/^Samples\/[A-Za-z0-9_.-]+\.wav$/.test(stem.relativePath) || !Number.isSafeInteger(stem.frames) || stem.frames < 1) throw new Error('Invalid project sample reference.');
    const track = xml.importNode(trackTemplate, true);
    track.setAttribute('Id', String(100 + index));
    const remappedIds = new Map<string, string>();
    for (const element of track.querySelectorAll('*')) {
      const old = element.getAttribute('Id');
      if (old && globalIdTag(element.tagName)) { const id = String(nextId++); remappedIds.set(old, id); element.setAttribute('Id', id); }
    }
    for (const element of track.querySelectorAll('PointeeId')) {
      const mapped = remappedIds.get(element.getAttribute('Value') ?? '');
      if (mapped) element.setAttribute('Value', mapped);
    }
    valueAt(track, 'Name > EffectiveName', stem.trackName);
    valueAt(track, 'Name > UserName', stem.trackName);
    valueAt(track, 'DeviceChain > Mixer > Speaker > Manual', stem.muted ? 'false' : 'true');
    track.querySelector('DeviceChain > Mixer > Sends')?.replaceChildren();
    const events = track.querySelector('DeviceChain > MainSequencer > Sample > ArrangerAutomation > Events');
    if (!events) throw new Error('Live template has no audio Arrangement lane.');
    const clip = parser.parseFromString(xmlClip(stem, options), 'application/xml');
    if (clip.querySelector('parsererror')) throw new Error('Could not create an audio clip.');
    events.replaceChildren(xml.importNode(clip.documentElement, true));
    tracks.append(track);
  }
  const tempo = live.querySelector('MainTrack > DeviceChain > Mixer > Tempo')!;
  valueAt(tempo, 'Manual', options.bpm);
  const tempoTarget = tempo.querySelector('AutomationTarget')!.getAttribute('Id');
  for (const env of live.querySelectorAll('MainTrack AutomationEnvelope')) {
    if (env.querySelector('EnvelopeTarget > PointeeId')?.getAttribute('Value') === tempoTarget) {
      for (const event of env.querySelectorAll('FloatEvent')) event.setAttribute('Value', String(options.bpm));
    }
  }
  const locators = live.querySelector('Locators > Locators')!;
  options.locators.forEach((marker, id) => {
    const doc = parser.parseFromString(`<Locator Id="${id}"><LomId Value="0" /><Time Value="${marker.beat}" /><Name Value="${escapeXml(marker.name)}" /><Annotation Value="" /><IsSongStart Value="${id === 0}" /></Locator>`, 'application/xml');
    locators.append(xml.importNode(doc.documentElement, true));
  });
  valueAt(live, 'NextPointeeId', nextId);
  const rawXml = new XMLSerializer().serializeToString(xml).replace(/\s*\/>/g, ' />');
  const serialized = `<?xml version="1.0" encoding="UTF-8"?>\n${rawXml.replace(/^<\?xml[^?]*\?>\s*/, '')}`;
  return gzipSync(strToU8(serialized), { level: 6, mtime: 0 });
}
