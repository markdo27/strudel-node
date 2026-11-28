export function App() {
  return (
    <main
      style={{
        minHeight: '100vh',
        backgroundColor: '#0A0A0B',
        color: '#F4F4F1',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        fontFamily: 'system-ui, sans-serif',
      }}
    >
      <h1 style={{ fontSize: '1.5rem', letterSpacing: '0.06em', margin: 0 }}>
        STRUDEL NODE <span style={{ color: '#FFD21F' }}>STUDIO</span>
      </h1>
      <p style={{ color: '#9A9A95', fontSize: '0.875rem', marginTop: '0.5rem' }}>
        Powered by Strudel (AGPL-3.0) - Source code
      </p>
    </main>
  );
}

export default App;
