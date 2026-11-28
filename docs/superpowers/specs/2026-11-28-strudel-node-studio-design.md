---
type: design-spec
status: ready-for-approval
created: 2026-11-28
updated: 2026-11-28
topic: strudel-node-studio
---

# Thiết kế hệ thống: Strudel Node Studio (Live-Jam Techno không code)

> Bản thiết kế đầy đủ cho web studio làm nhạc live-jam theo mô hình node, dùng Strudel làm lõi pattern và âm thanh gốc kết hợp lớp WebAudio FX DSP thời gian thực, ưu tiên Techno, tích hợp cấu trúc bài hát (Stage Collector Graph) và xuất trực tiếp sang Ableton Live 12.

## 1. Ý định và lý do xây dựng (Intent & Why)

Nhiều người thích sức mạnh tạo nhạc live bằng pattern của Strudel REPL, nhưng rào cản lớn nhất là phải nhớ cú pháp, tên hàm và hàng chục tham số (`lpf`, `lpq`, `struct`, `jux`, `orbit`...). Ngược lại, các DAW như Ableton Live rất mạnh nhưng nặng menu, plugin và automation khi chỉ muốn jam nhanh, thử ý tưởng và tìm cảm hứng từ chất âm.

Mục tiêu của dự án là tạo ra một **nhạc cụ web live-jam không code**, dùng Strudel làm động cơ pattern và nhạc cụ ẩn bên dưới, kết hợp 4 yếu tố trong một giao diện thân thiện cho người mới:

1. **Stage Collector Graph (Mô hình B):** Mỗi chuỗi âm thanh (`Kick`, `Hi-Hat`, `Snare/Perc`, `Acid 303`, `Sub Bass`, `Dark Pad`) chỉ tồn tại một lần trên bảng node; các đoạn bài hát (`INTRO -> BUILD -> MAIN -> BREAK -> OUTRO -> MASTER`) là các **Stage Node** nằm ngay trên cùng đồ thị. Người dùng cắm/rút dây nối để quyết định âm thanh nào chơi ở đoạn nào, hoặc rẽ nhánh 1 âm qua FX riêng trước khi vào `BUILD` và đi thẳng vào `MAIN`.
2. **Cảm hứng từ chất âm trước, sequence sau:** Không để người mới bấm ra tiếng beep khô khan. Mỗi node nhạc cụ ra loa với chất âm Techno dày, chắc, có bộ pha trộn chất âm trực quan, khoá tông/nhịp (Scale/BPM lock) và nút **Inspire** gợi ý biến thể hay.
3. **Gọn lúc bắt đầu, sâu khi cần (Progressive Depth) + Preset Node theo ngữ cảnh:** Mặc định mỗi node chỉ có 3-4 núm dễ hiểu và pattern trực quan. Khi cần đào sâu, người dùng mở tầng sâu trong node hoặc cắm thêm các node FX/biến đổi rời. Hệ thống preset chia cả từng node lẫn cụm node theo đúng thời điểm (vd: *Starter Drum Kit* lúc mới mở, cụm *Snare Roll + Filter Riser* khi đang đứng ở `BUILD`).
4. **Web studio trước, xuất được sang Ableton Live 12:** Mọi thứ chạy thuần trên trình duyệt (không cần đăng nhập/server), lưu/mở patch cục bộ, và xuất gói **Ableton Project ZIP** gồm file `.als` (Audio Tracks + BPM + Stage Locators cho Live 12), WAV Stems từng track, và file MIDI (`.mid`) có mốc đoạn.

## 2. Mục tiêu, ngoài phạm vi và điều tuyệt đối tránh

### Mục tiêu bản v1 (Goals)
- **Chơi được ngay trong 10 giây:** Mở trang lên có thể bấm Play nghe ngay một Techno Starter Rig đã nối sẵn để rút/cắm dây thử, hoặc chọn *Starter Drum Kit* / *Empty Guided Canvas* để tự dựng từ Kick -> Hi-Hat -> Snare -> Acid/Pad.
- **Zero-code trên giao diện chính:** Không hiển thị code Strudel trong lúc chơi. (Chỉ có mục tuỳ chọn ẩn "Copy Strudel Pattern" trong menu Export để xuất khung pattern gốc cho người tò mò.)
- **Live jamming mượt, không khựng tiếng:** Cắm/rút dây, bật/tắt step, kéo núm FX và chuyển `LOOP STAGE` <-> `FLOW SONG` cập nhật nhạc mượt mà không dừng nhạc hay vỡ tiếng.
- **Chất âm Techno thực sự thuyết phục:** Kết hợp bộ sample trống Techno tuyển chọn (909/808/industrial) tích hợp sẵn trong app, synth 303 ladder filter / sub / supersaw của Strudel, **lớp WebAudio FX DSP thời gian thực** (quét sweep mượt giữa hợp âm đang ngân, rumble hậu-reverb chuẩn Techno, stutter gate audio-rate, sidechain ducking thật) và chuỗi Master Bus WebAudio (glue compressor + limiter).
- **Hướng dẫn thông minh theo ngữ cảnh (Smart Guide):** Mỗi Stage Node hiện các role slot (`pulse`, `bass`, `top`, `space`) sáng lên khi được nối đúng vai trò, kèm 1 thanh gợi ý nhẹ theo đúng trạng thái hiện tại (tắt/mở được).
- **Lưu trữ và xuất Ableton Live 12:** Auto-save trên trình duyệt (`localStorage`), lưu/mở file `.json`, chia sẻ qua link (khi patch đủ gọn), thu/xuất stereo WAV master (`-14 LUFS`), và xuất gói **Ableton Project ZIP** gồm `.als` (Live 12 Audio Tracks + Stage Locators), WAV Stems pre-master (có checkbox bật/tắt sidechain, mặc định Bật), và thư mục `MIDI/*.mid`.

### Ngoài phạm vi bản v1 (Non-Goals)
- Không có tài khoản người dùng, đăng nhập, cơ sở dữ liệu cloud hay thư viện cộng đồng online.
- Không hỗ trợ sửa code Strudel ngược lại thành đồ thị node (biên dịch chỉ đi **1 chiều: Graph -> Strudel Pattern + WebAudio FX Graph**).
- Không kết nối phần cứng MIDI trực tiếp (WebMIDI) hay Ableton Link trong v1.
- Không hỗ trợ người dùng tự tải lên file sample cá nhân (custom sample upload) trong v1.
- Không nhúng native `<MidiClip>` XML vào bên trong `.als` trong v1 (file `.mid` đặt gọn trong thư mục `MIDI/` của gói ZIP để bảo đảm độ ổn định tuyệt đối cho `.als`).
- Không tối ưu chỉnh sửa đồ thị phức tạp cho màn hình điện thoại nhỏ; giao diện v1 ưu tiên desktop/laptop ngang từ `1280px` trở lên (màn hình nhỏ hiện thông báo khuyên dùng desktop).

### Điều tuyệt đối tránh (Anti-Goals)
- **Tiếng nhạc mờ nhạt như đồ chơi:** Không chấp nhận âm thanh mỏng, thiếu sub/punch, hoặc bị đục do bass chồng kick.
- **Biệt ngữ code/DSP đè lên mặt người mới:** Không đặt tên núm là `lpq`, `pdecay`, `struct`, `cps`, `orbit` ở tầng gọn; dùng ngôn ngữ âm nhạc (*Punch*, *Rumble*, *Bite*, *Tone*, *Space*).
- **Rối dây (wire spaghetti):** Khi có 6-8 nhạc cụ nối vào 5 Stage, tuyệt đối không để hàng chục sợi dây sáng ngang nhau gây hoa mắt; dây của các Stage không active phải tự mờ xuống ~18%.
- **Giao diện "basic / kiểu AI tạo sẵn":** Không dùng màu tím, không nhồi quá nhiều card/chữ giải thích dài dòng; giữ tinh thần nhạc cụ công nghiệp tối giản đen/trắng + 1 màu nhấn vàng tín hiệu (`#FFD21F`), chữ Google Sans + JetBrains Mono, dây nối và node có phản hồi nhịp âm thanh sống động.
- **Crash âm thanh khi jam:** Thao tác nhanh, rút dây giữa chừng hoặc tạo vòng lặp dây không bao giờ được làm chết `AudioContext`; nếu biên dịch lỗi thì giữ nguyên groove cũ đang chạy và báo lỗi nhẹ.

## 3. Ràng buộc kỹ thuật và pháp lý (Constraints)

- **Giấy phép AGPL-3.0-or-later:** Các gói `@strudel/core`, `@strudel/mini`, `@strudel/tonal`, `@strudel/transpiler`, `@strudel/webaudio` dùng AGPL-3.0-or-later. Khi deploy web app lên Vercel, repo GitHub phải ở chế độ **public**, có file `LICENSE` AGPL-3.0 và link "Powered by Strudel (AGPL-3.0) - Source code" trong footer / hộp thoại About (tương tự `markdo27/dollyzoom`).
- **100% Client-side:** Chạy bằng Vite + React + TypeScript + `@xyflow/react`, không cần backend.
- **Tài nguyên âm thanh offline-safe và sạch bản quyền:** Không phụ thuộc CDN bên ngoài cho bộ trống cốt lõi. Bộ sample trống Techno (909/808/industrial kicks, hats, claps, snares, percs) nằm ngay trong `public/samples/techno/*.wav`, được sinh quy trình (procedural DSP synthesis) hoặc từ nguồn CC0 đã kiểm định và commit thẳng vào repo.
- **Chuẩn `.als` Ableton Live 12:** Bám theo schema Live 12 thực tế đã xác minh trên máy người dùng (`the earlier dollyzoom project-ableton\_ref\default.xml`, `MajorVersion="5" MinorVersion="12.0_12049"`).
- **Chính sách Autoplay của trình duyệt:** Chỉ khởi tạo/resume `AudioContext` khi người dùng bấm nút Play hoặc tương tác trực tiếp.

## 4. Các phương án kiến trúc đã cân nhắc (Approaches)

Ba phương án kiến trúc đã được đặt lên bàn cân:

1. **Hướng 1 - Strudel Real-time + Lớp WebAudio FX/DSP Techno + React Flow *(Đã chọn - Chốt 1A)*:**
   Dùng trực tiếp `@strudel/*` (v1.2.6 / webaudio v1.3.0) làm động cơ pattern, scale, sample và synth từng kênh; gắn **lớp WebAudio FX & Sidechain DSP thời gian thực** cho 6 node FX và Master Bus (cùng 1 bộ dựng đồ thị WebAudio này chạy đồng nhất trong `OfflineAudioContext` khi xuất stem); giao diện dùng React Flow tuỳ biến cho Stage Collector Graph. Xuất Ableton Live 12 bằng `pattern.queryArc()` + offline render chia lát + template XML Live 12.
   - *Đánh đổi:* Kéo núm FX và sweep giữa nốt ngân dài cực mượt, rumble/chop/xếp chồng FX đúng chất Techno; mục phụ "Copy Strudel Pattern" chỉ xuất khung pattern gốc (không 1:1 phần FX khi dán sang `strudel.cc`); repo phải public theo AGPL-3.0.
2. **Hướng 2 - Thuần Strudel + Tự viết đồ thị Node bằng Canvas/SVG:**
   Bỏ React Flow và lớp WebAudio FX ngoài, dùng 100% superdough mặc định và tự code hệ kéo-thả/zoom/dây.
   - *Lý do loại:* Không quét sweep mượt giữa hợp âm ngân dài, dễ bị ghi đè tham số khi xếp chồng FX lên Acid 303, chất âm Techno mỏng hơn, và tốn nhiều công xây lại hạ tầng đồ thị node.
3. **Hướng 3 - Strudel chỉ tính Pattern + Tự viết toàn bộ synth/sampler engine WebAudio riêng:**
   Chỉ dùng `@strudel/core` để tính lịch nốt, tự lập trình toàn bộ synth/sampler.
   - *Lý do loại:* Khối lượng kỹ thuật phình to gấp nhiều lần và tách xa nền tảng Strudel ban đầu, trong khi vẫn bị ràng buộc AGPL nếu giữ `@strudel/core`.

## 5. Thiết kế sản phẩm và giao diện (Product & UX Spec)

### 5.1 Bố cục không gian làm việc (Workspace Layout)
Màn hình chia thành 4 vùng rõ ràng, ưu tiên 80% diện tích cho bảng node:

- **Thanh điều khiển trên cùng (Top Transport Bar):**
  - Nút `PLAY / STOP` (phím tắt `Space`), chọn chế độ `LOOP STAGE` (lặp vô tận Stage đang chọn để jam) hoặc `FLOW SONG` (chạy lần lượt trục Stage từ Stage đang chọn trở đi, hết `OUTRO` vòng lại `INTRO`).
  - Điều khiển toàn cục: `BPM` (kéo hoặc nhập, mặc định `132`, dải `110-155`), `Key & Scale` (mặc định `F Minor`, có thêm `A Minor`, `C Minor`, `D Minor`, `G Phrygian`, `D Dorian`), `Swing` (`0-35%`), đồng hồ `Stage / Bar / Beat` sống.
  - Nút chọn nhanh **Starter Rig** (4 bài mẫu Techno + *Starter Drum Kit* + *Empty Guided*), nút `Undo / Redo`, và nút `Save / Export` (Save JSON / Share Link / Record WAV / Export Ableton / Copy Strudel Pattern).
- **Khay Preset Node bên trái (Collapsible Contextual Drawer):**
  - 5 tab gọn: **Suggested** (tự lọc theo Stage đang focus và vai trò bài đang thiếu), **Drums**, **Bass & Synth**, **FX & Motion**, **Kits & Transitions**.
  - Mỗi mục preset có nút `Preview` (nghe thử nhanh 1 bar) và `+ Add` (tự đặt node vào vị trí gọn và nối sẵn vào Stage đang focus nếu hợp lệ; cũng hỗ trợ kéo thả thẳng ra canvas).
- **Bảng Node chính (Stage Collector Canvas - React Flow tuỳ biến):**
  - Nền tối `#0A0A0B` chấm lưới nhẹ.
  - **Khu trái & giữa:** Sound Nodes & FX Nodes, tín hiệu chạy từ trái sang phải.
  - **Trục phải (Song Structure Spine):** Các Stage Node xếp theo thứ tự bài (`01 INTRO`, `02 BUILD`, `03 MAIN`, `04 BREAK`, `05 OUTRO`) nối liên tiếp nhau và đổ về `MASTER` Node. Hỗ trợ `+ Stage` (vd `DROP 2`), đổi tên, sắp xếp lại thứ tự, và đổi độ dài (`4 / 8 / 16 / 32` bars).
  - **Quy tắc hiển thị dây nối (Anti-Spaghetti):**
    - Dây thuộc Stage **đang phát / đang chọn**: sáng màu vàng tín hiệu `#FFD21F`, có **hạt xung nhịp** chạy dọc dây đúng vào thời điểm từng nốt kêu.
    - Dây nối tới các Stage khác: tự động mờ xuống ~18% (`#3C3C44`).
    - Rê chuột vào bất kỳ Sound Node hoặc Stage Node nào sẽ tạm thời làm sáng toàn bộ nhánh dây của riêng node đó.
  - **Chống vòng lặp (Cycle Guard):** Không cho phép nối ngược gây vòng lặp vô hạn (`FX -> Sound`, `Stage -> FX`, `Master -> bất kỳ node nào`); cảnh báo nhẹ khi kéo sai chiều.
- **Thanh Smart Guide nổi gọn (Bottom Center Pill):**
  - Hiện 1 dòng gợi ý ngắn gọn theo trạng thái thực tế của đồ thị, kèm 1 nút hành động nhanh. Tắt/mở được bằng 1 click.

### 5.2 Hệ thống Node và Độ sâu tăng dần (Node Grammar & Progressive Depth)

Mỗi **Sound Node** có 2 trạng thái: **Compact (mặc định)** và **Expanded (nút `Deep`)**, kèm:
- Tiêu đề + nhãn vai trò (`PULSE`, `TOP`, `PERC`, `BASS`, `SPACE`) + đèn LED nháy theo tín hiệu thật.
- Dropdown chọn nhanh **Preset của riêng node** (đổi chất âm/groove ngay trên node mà không đứt dây).
- Nút **Inspire**: sinh biến thể groove hoặc chất âm mới trong khuôn khổ Techno đúng tông/nhịp (undo được bằng `Ctrl+Z`).
- Nút **Mute / Solo** nhanh để biểu diễn live.

#### 6 loại Sound Node cốt lõi trong v1

| Loại Node | Role | Trạng thái Compact (Mặc định) | Trạng thái Expanded (Mở sâu) |
|---|---|---|---|
| **Kick** | `pulse` | Preset, 3 núm (*Punch*, *Rumble*, *Drive*), 16-step bar, nút *Inspire* | Blend 909 sample / sub synth `sbd`, Sub Decay, Pitch Punch, Sidechain Trigger on/off, Rumble Tone |
| **Hi-Hat** | `top` | Preset, 3 núm (*Openness*, *Movement*, *Brightness*), 16-step bar (2 mức accent), *Inspire* | Closed/Open blend, chế độ **Euclidean** (`hits / steps / rotate`), Stereo Drift, High-pass trim |
| **Snare / Perc** | `perc` | Sound (909 Clap / Industrial Snare / Rim / Metal), 3 núm (*Snap*, *Space*, *Fill*), 16-step bar, *Inspire* | Bandpass tone, Pitch, **Auto-Build Roll** (tự nhân đôi nhịp 2 bar cuối của Stage, reset theo Stage entry) |
| **Acid 303** | `bass` | Preset riff, 3 núm (*Tone/Cutoff*, *Bite/Res*, *Drive*), 16-step pitch/accent (khoá Scale), *Inspire* | Saw/Square, Filter Env Depth, Decay, Slide/Accent density, Octave (`1-3`), Sidechain Duck depth |
| **Sub / Rolling Bass** | `bass` | Groove (Offbeat / Rolling 16th / Hypnotic), 3 núm (*Weight*, *Tone*, *Duck*), 8-step root/interval (khoá Scale), *Inspire* | Sub/Saw blend, Decay, Bar Transpose progression (reset theo Stage entry), Sidechain Duck depth |
| **Dark Pad / Stab** | `space` | Mode (Drone Pad / Dub Chord / Warehouse Stab), 3 núm (*Darkness*, *Space*, *Motion*), vòng hợp âm khoá Scale, *Inspire* | Attack/Release, Euclidean rhythm cho Stab, Detune/Chorus, High-pass trim, Sidechain Duck depth |

#### 6 loại FX & Motion Node (Chạy bằng WebAudio DSP thời gian thực)
Người dùng có thể kéo 1 FX Node thả thẳng lên sợi dây đang nối để tự chèn vào giữa (auto-splice), rẽ nhánh 1 Sound Node qua 2 FX khác nhau vào 2 Stage khác nhau, hoặc gom nhiều Sound Node vào chung 1 FX Node (**FX fan-in được phép**):

1. **Filter:** Mode (`Lowpass` / `Highpass` / `Bandpass`), *Tone*, *Resonance*, *Auto-Move* (WebAudio LFO -> BiquadFilter frequency, quét mượt giữa nốt đang ngân).
2. **Filter Riser / Sweep:** Đồng bộ chính xác theo `stageEntryBar` và `stageBars` của Stage mà nó nối vào. Chọn kiểu (`Open Up`, `Close Down`, `Tension Rise`), *Start*, *End*, *Noise Lift* (bộ sinh white-noise highpass sweep). **Hỗ trợ nối độc lập (0 Sound Node đầu vào)** khi `Noise Lift > 0` để làm noise riser thuần cho `BUILD`.
3. **Rumble:** Chuyển tín hiệu (thường là Kick) thành techno rumble bằng **dark reverb -> Lowpass 130Hz -> Sidechain ducking** (`Sub Level`, `Room Size`, `Tone`). Mặc định chạy ở chế độ **Inline Insert (`Dry Pass: ON`)** kèm nút gạt `Wet Only` (để `Kick -> Rumble -> MAIN` giữ nguyên kick gốc mà không mất punch). Khi có `Rumble` FX nối ngoài, UI nhắc nhẹ hoặc cho phép hạ núm *Rumble* nội bộ của Kick về 0 để tránh chồng 2 lớp rumble.
4. **Tape Delay:** *Sync* (`3/16`, `1/8`, `1/4`, `3/8` tính theo BPM), *Echoes (Feedback)*, *Mix*, *Darkness* (lowpass trong vòng feedback).
5. **Hall Space:** *Size*, *Mix*, *Low Cut* (highpass đầu vào reverb để tránh bùn trầm).
6. **Drive & Chop:** *Grit* (WaveShaper saturation kèm oversampling), *Chop* (off / 8th / 16th / stutter gate bằng audio-rate WebAudio GainNode đồng bộ clock), *Mix* (true dry/wet parallel blend).

#### Quy tắc Topology FX (Chống trùng tín hiệu khô - Auto-Send Guard)
- **FX Fan-In:** Được phép nối nhiều Sound Node vào chung 1 FX Node (vd `Kick + Hat + Acid -> Filter Riser -> BUILD` hoặc `Acid + Pad -> Hall Space -> BREAK`).
- **Parallel Auto-Send:** Nếu cùng 1 Sound Node vừa nối trực tiếp vào Stage `S` (`Sound -> S`) vừa đi qua một FX không gian/rumble tới **cùng** Stage `S` (`Sound -> Hall Space / Tape Delay / Rumble -> S`), nhánh qua FX đó tự động tắt tín hiệu khô (`Dry = 0`, hiện nhãn `AUTO SEND`) để không bao giờ bị nhân đôi âm lượng hoặc lệch pha.

#### Stage Node & Master Node
- **Stage Node (`INTRO`, `BUILD`, `MAIN`, `BREAK`, `OUTRO`, + Stage tuỳ chỉnh):** Hiện tên, số bar (`4/8/16/32`), thanh playhead tiến độ, Energy 1-5 vạch, và **Role Pills** gợi ý (`pulse`, `bass`, `top`, `space`, `tension`).
- **Master Node:** Âm lượng tổng, đồng hồ stereo + mini oscilloscope thời gian thực, công tắc **Auto-Sidechain** (tự nén bass/pad theo Kick), nút **Rec WAV** và **Export Ableton**.

### 5.3 Hệ thống Preset Node theo ngữ cảnh (Contextual Preset System)

1. **24+ Preset từng Node** chia theo 4 màu Techno chủ đạo: *Berlin Warehouse (134 BPM, F Minor)*, *Acid 303 Peak-Time (138 BPM, A Minor)*, *Hypnotic Minimal (128 BPM, D Minor)*, *Industrial 90s / EBM (124 BPM, C Minor)*.
2. **6 Starter Rigs:** 4 full Techno Rigs tương ứng 4 màu trên + **Starter Drum Kit** (`Kick + Hi-Hat + Clap -> INTRO / MAIN / OUTRO`) + **Empty Guided Canvas**.
3. **Stage Transition Kits:** *Build-Up Tension Kit* (`Snare Roll + Filter Riser -> BUILD`), *Warehouse Rumble Pack* (`Kick -> Rumble -> MAIN`), *Atmospheric Break Kit* (`Dark Pad -> Hall Space -> BREAK`), *Dub Techno Echo Stab* (`Warehouse Stab -> Tape Delay -> MAIN & BREAK`).

## 6. Kiến trúc kỹ thuật (Technical Architecture)

### 6.1 Mô hình dữ liệu (`PatchDocument` v1)
Toàn bộ trạng thái studio lưu trong một JSON thuần có phiên bản (`schemaVersion: 1`), quản lý bằng **Zustand** + undo/redo (50 bước):

```ts
export interface PatchDocument {
  schemaVersion: 1;
  meta: {
    name: string;
    bpm: number;              // 110..155
    rootNote: string;         // 'F', 'A', 'C', 'D', 'G', ...
    scale: 'minor' | 'phrygian' | 'dorian' | 'harmonicMinor';
    swing: number;            // 0..0.35
    autoSidechain: boolean;
  };
  transport: {
    playMode: 'loop' | 'flow';
    activeStageId: string;
    stageQuantize: 'bar' | 'beat' | 'instant'; // mặc định 'bar'
    editQuantize: 'beat' | 'instant';          // mặc định 'beat' cho cắm/rút dây & mute
  };
  stageOrder: string[];
  nodes: StudioNode[];        // SoundNode | FxNode | StageNode | MasterNode
  edges: StudioEdge[];        // { id, source, target }
}
```

### 6.2 Kiến trúc Hybrid: Strudel Voice Generator + WebAudio FX Routing Graph (`src/compiler/` & `src/audio/`)

Để giải quyết triệt để giới hạn của `superdough` (chỉ đọc tham số tại thời điểm onset, thứ tự DSP cố định), hệ thống tách rõ 2 tầng phối hợp nhịp nhàng:

1. **Tầng 1 - Strudel Pattern & Voice Core (`src/compiler/strudel-compiler.ts`):**
   - Mỗi `SoundNode` được biên dịch thành 1 biểu thức Strudel độc lập sinh ra âm thanh sạch (sample trống 909/808/industrial + synth `sbd` / `sawtooth` ladder filter 303 / `supersaw` / `white` noise) và gán vào một **orbit riêng (`orbitId` 1..N)** tương ứng với từng `SoundNode` (cố định theo node).
   - Mỗi hap mang theo `voiceId` (`nodeId`) để lớp UI đồng bộ đèn LED, bước step đang chạy và hạt xung sáng dọc dây nối.
   - Không để `FxNode` ghi đè tham số `lpf`/`distort` lên `SoundNode` trong Strudel; Strudel chỉ lo **pattern, scale, swing, auto-build snare roll, bar transpose, và âm thanh gốc của nhạc cụ**.
2. **Tầng 2 - Real-Time WebAudio FX & Sidechain Graph (`src/audio/fx-graph.ts`):**
   - Tách đầu ra của từng orbit Strudel (thông qua `getSuperdoughAudioController()` / per-orbit WebAudio output bus) đưa vào **đồ thị WebAudio FX thực** được dựng đúng theo các cạnh `Sound -> FX* -> Stage` trong `PatchDocument`:
     - Mỗi `FxNode` là một cụm WebAudio nodes thực (`BiquadFilterNode`, `DelayNode`, `ConvolverNode`, `WaveShaperNode`, `GainNode`, `OscillatorNode` LFO).
     - Mỗi Stage `S` có một **Stage Gate GainNode** (`gain = 1` khi `S` đang active, `0` khi không active, crossfade 8ms tại ranh giới bar để không bao giờ bị tiếng tách click, mà đuôi reverb/delay của Stage trước vẫn ngân tự nhiên).
     - **Real Sidechain Ducking Bus:** Tín hiệu trigger từ `Kick` (khi `autoSidechain` bật và `sidechainTrigger = true`) điều khiển `GainNode` ducker của các bus `bass` / `space` / `rumble` theo envelope attack/release chính xác theo BPM (hoạt động đồng nhất cả ở chế độ live lẫn offline export).
     - **FX Knob Smoothing:** Mọi thao tác kéo núm FX gọi `AudioParam.setTargetAtTime(val, ctx.currentTime, 0.02)` nên nghe mượt tức thì không cần chờ nốt kế tiếp.
     - **Stage-Synced Automation:** `Filter Riser / Sweep` cập nhật tần số filter và mức `Noise Lift` liên tục theo tiến độ `(currentCycle - stageEntryCycle) / stageBars` (từ 0.0 -> 1.0), nên luôn bắt đầu từ đúng 0% khi vào Stage và quét mượt xuyên suốt hợp âm `Dark Pad` đang ngân dài.
   - **Master Bus:** Tất cả Stage đổ vào `Master Gain -> HPF 28Hz -> Soft Glue Compressor -> True-Peak Limiter -> AnalyserNode -> ctx.destination`.
   - **Copy Strudel Pattern (Menu Export):** Xuất mã Strudel gốc của toàn bộ Sound Node kèm comment ghi chú chuỗi FX, ghi rõ là bản xuất pattern-level (vì FX chạy ở lớp WebAudio DSP).

### 6.3 Live Stage Sequencer State Machine (`src/audio/stage-sequencer.ts`)

Thay vì dùng `arrange()` tĩnh cho chế độ chơi live (vốn phụ thuộc `t % totalBars` nên không nhảy Stage hay reset sweep về 0% được), chế độ live dùng một **Bar-Clocked Stage Sequencer** nhẹ nằm trên `Cyclist` clock:

- Theo dõi `currentStageId`, `stageEntryCycle`, `stageBars`, và `pendingTransition` (hàng đợi chuyển Stage).
- **Quy tắc hành vi live (Lựa chọn mặc định của thiết kế):**
  1. Bấm vào tiêu đề Stage khác khi đang ở `FLOW SONG`: xếp hàng chuyển sang **bar 0 của Stage đó** vào đầu ô nhịp tiếp theo (theo `stageQuantize`, mặc định `'bar'`), rồi **tiếp tục FLOW** các Stage phía sau. (Muốn khoá lặp Stage đó thì bấm nút `LOOP STAGE`.)
  2. Chuyển `LOOP STAGE -> FLOW SONG` giữa chừng: **chạy tiếp từ Stage đang phát** trở đi; khi hết Stage cuối (`OUTRO`), **vòng mượt lại Stage đầu (`INTRO`)**.
  3. Mỗi khi vào 1 Stage (dù do tự chuyển trong `FLOW` hay do người dùng bấm chọn): `stageEntryCycle` được gán bằng cycle hiện tại, các pattern có tính chu kỳ theo Stage (`Snare Auto-Build Roll`, `Bass Bar Transpose`) được dịch pha (`late(stageEntryCycle)`) và `Filter Riser` reset về đúng **0%**.
  4. **Quantization tách biệt:** Chuyển Stage mặc định theo `'bar'`; cắm/rút dây và Mute/Solo áp dụng ở mốc `'beat'` (hoặc `'instant'` tuỳ chọn); kéo núm FX ăn mượt ngay lập tức (20ms ramp); sửa step/pattern debounce 40ms và áp vào lookahead cycle kế tiếp. Nếu compile/eval lỗi, giữ nguyên pattern cũ đang phát.
- Còn Strudel `arrange([bars1, ...], [bars2, ...])` được dành riêng cho **chế độ Offline Export toàn bài** để bảo đảm tính xác định từng mẫu (sample-accurate).

### 6.4 Bộ Sample Techno cục bộ (`public/samples/techno/`)
- Đóng gói sẵn **20-24 one-shot Techno WAV** (909 Kick x4, Industrial Kick x2, Closed Hat x4, Open Hat x3, 909 Clap x2, Industrial Snare x3, Rim/Metallic Perc x4, Crash/Noise Hit x2), tổng dung lượng `< 1.5 MB`, nạp qua `samples(TECHNO_SAMPLE_MAP, '/samples/techno/')`.
- Được sinh bằng script DSP quy trình (hoặc nguồn CC0 đã xác minh) và commit trong repo để chạy offline-safe 100%, không rủi ro bản quyền và không phụ thuộc CDN.

### 6.5 Quy trình xuất Ableton Live 12 (`src/export/`)
Chạy 100% trên trình duyệt (có thanh tiến trình và nút huỷ), đóng gói thành `<TrackName> Project.zip`:

- **Tuỳ chọn trong hộp thoại Export:**
  - Checkbox **"Bake sidechain ducking into stems"** (mặc định: **Bật**).
  - Checkbox **"Include Master Mix (-14 LUFS)"** (mặc định: **Bật**).
- **1. Audio Stems (`Samples/*.wav` - 44.1kHz, stereo, 16-bit PCM, pre-master relative gain):**
  - **Per-Sound Stems:** Với mỗi Sound Node có kết nối tới ít nhất 1 Stage, dùng chính `OfflineAudioContext` (lịch chia lát suspend/resume như `dollyzoom/src/audio/strudel.ts`) + cùng bộ **WebAudio FX Graph** (`src/audio/fx-graph.ts`) để render toàn bộ `totalBars` (+ 2 bar reverb/delay tail).
    - Khi **Bake sidechain = ON**: lập lịch thêm kênh Kick trigger (không nối ra output của stem) để điều khiển bộ ducker của Bass/Acid/Pad/Rumble y như lúc jam.
    - Khi **Bake sidechain = OFF**: bỏ qua ducker để producer tự đặt Glue Compressor sidechain trong Ableton.
  - **Shared FX / Standalone Noise Lift Stems:** Nếu một FX Node có nhiều Sound Node gom vào (fan-in) hoặc một `Filter Riser` chạy độc lập (`Noise Lift`), render nhánh FX đó thành stem riêng (`Samples/FX_<Name>_<bpm>bpm.wav`) thay vì nhân bản lên từng Sound stem, để khi gộp tất cả stem trong Ableton tổng tín hiệu khớp 100%.
  - **Master Mix (`Samples/Master_Mix_<bpm>bpm.wav`):** Render toàn bài và chạy chuẩn hoá 2-pass **ITU-R BS.1770 K-weighted `-14 LUFS` + true-peak limiter `-1 dBTP`** (tái sử dụng trực tiếp thuật toán đã kiểm chứng từ `dollyzoom/src/audio/master.ts`), trong khi từng stem giữ nguyên mức pre-master để không bị nhảy gain khi mix lại.
- **2. MIDI Files (`MIDI/*.mid` - SMF 480 PPQ):**
  - Query `pattern.queryArc(0, totalBars)` cho từng Sound Node, chuyển thành file `.mid` riêng (`MIDI/01_Kick_909.mid`, `MIDI/03_Acid_303.mid`...) và 1 file tổng hợp `MIDI/All_Tracks.mid`.
  - Dùng ánh xạ GM Drum Rack cho trống (Kick=36, Snare=38, Clap=39, Closed Hat=42, Open Hat=46, Perc=43/47), cao độ nốt thật cho Bass/Acid/Pad, kèm Meta Event Tempo và **Stage Marker events** (`INTRO`, `BUILD`, `MAIN`, `BREAK`, `OUTRO`).
- **3. Ableton Live 12 Set (`<TrackName>.als`):**
  - Dựng cây XML chuẩn **Ableton Live 12** (`MajorVersion="5" MinorVersion="12.0_12049"`, nén bằng `CompressionStream('gzip')`) dựa trên mẫu thực tế `the earlier dollyzoom project-ableton\_ref\default.xml`:
    - Cài sẵn Tempo (`BPM`) và Time Signature (`4/4`).
    - Đặt **Cue Point Locators** đúng toạ độ beat của mỗi Stage (`INTRO`, `BUILD`, `MAIN`, `BREAK`, `OUTRO`).
    - Tạo sẵn các **Audio Track** đặt tên theo từng Sound stem + Shared FX stem, trỏ đường dẫn tương đối tới `Samples/<stem>.wav` (file `.mid` đặt sẵn trong thư mục `MIDI/` để kéo thả khi muốn thay VST/synth ngoài).
- **4. Kiểm thử tự động:**
  - Unit test kiểm tra `.als` giải nén gzip ra XML hợp lệ, khớp `FileRef` relative path tới file trong ZIP, khớp BPM và beat của từng Locator; test parse ngược `.mid` khớp số nốt, cao độ và marker; test WAV header/độ dài/headroom và kiểm tra tổng hợp stem. (Và kiểm tra mở trực tiếp file `.als` bằng Ableton Live 12 trên máy sau khi dựng xong.)

## 7. Quyết định để mở cho Builder & Các lựa chọn mặc định đã chốt

### Để mở cho bước lập kế hoạch và lập trình (Left to the Builder)
- Cấu trúc thư mục chi tiết trong `src/`, tách component React Flow và chiến lược memoization để giữ 60 fps khi kéo node lúc nhạc đang phát.
- Cách lấy node WebAudio per-orbit cụ thể từ `@strudel/webaudio` (`getSuperdoughAudioController()` / custom orbit routing) sao cho sạch, không rò rỉ WebAudio node khi hot-swap, và chạy đồng nhất giữa `AudioContext` (live) và `OfflineAudioContext` (export).
- Thư viện nén ZIP thuần JS (như `fflate` hoặc writer ZIP gọn nhẹ) và chi tiết thuật toán nút *Inspire* (miễn là luôn khoá Scale và trong phạm vi Techno).
- Bộ kiểm thử chi tiết (Vitest unit tests cho compiler/sequencer/FX graph/WAV/MIDI/ALS + Playwright E2E browser tests).

### Các lựa chọn thiết kế đã đặt mặc định (Để bạn kiểm tra khi đọc)
1. **Vị trí repo & tên tạm:** Tạo repo độc lập tại `the repo root` (bạn có thể đổi tên thương hiệu trước khi tạo repo), public trên GitHub (`markdo27/...`) theo AGPL-3.0 và deploy lên Vercel.
2. **Ngôn ngữ giao diện (UI language):** Tiếng Anh ngắn gọn, dùng thuật ngữ âm nhạc quốc tế (`Kick`, `Intro`, `Build`, `Main`, `Break`, `Outro`, `Punch`, `Rumble`, `Bite`) - đồng bộ với `dollyzoom` và các nhạc cụ/DAW.
3. **Ngôn ngữ thị giác (Visual style):** Tối giản đen/xám trầm (`#0A0A0B` / `#141418`), chữ trắng `#F4F4F1`, dùng **1 màu nhấn vàng tín hiệu `#FFD21F`** cho dây active, playhead và trạng thái chọn; font Google Sans + JetBrains Mono.
4. **Hành vi Stage Sequencer live:** Bấm Stage khác khi đang `FLOW` sẽ nhảy tới bar 0 của Stage đó ở đầu ô nhịp tiếp theo và tiếp tục `FLOW`; chuyển `LOOP -> FLOW` đi tiếp từ Stage đang chơi và vòng lại `INTRO` sau `OUTRO`; mỗi khi vào Stage thì `Filter Riser`, `Auto-Build Roll`, `Bar Transpose` reset về bar 0; chuyển Stage mặc định quantize theo `bar`, cắm/rút dây theo `beat`, núm FX mượt ngay (20ms).
5. **Quy tắc nối dây FX:** `Rumble` là insert giữ kick khô mặc định (có nút `Wet Only`); nhánh FX song song với đường khô vào cùng 1 Stage tự động chuyển sang `AUTO SEND` (không nhân đôi tín hiệu khô); cho phép gom nhiều Sound vào 1 FX (fan-in) và cho phép `Filter Riser` nối độc lập làm noise riser; FX dùng chung xuất thành stem riêng trong Ableton ZIP.
6. **Chuẩn âm lượng xuất:** `Master_Mix.wav` dùng chuẩn hoá 2-pass BS.1770 `-14 LUFS` (như `dollyzoom`), còn từng WAV Stem giữ mức pre-master đồng nhất để cộng lại trong Ableton khớp đúng bản mix.
