// 転送クレジット上限到達時の画面。殻の転送自体を止めるため、
// できるだけ小さい静的な表示だけにする。
export default function TcBlockedPage() {
  return (
    <main
      style={{
        minHeight: '100dvh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontFamily: 'sans-serif',
        padding: '24px',
        textAlign: 'center',
      }}
    >
      <p>ただいま混み合っています</p>
    </main>
  );
}
