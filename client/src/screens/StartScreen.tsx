type StartScreenProps = {
  joining: boolean;
  notice: string;
  onStart: () => void;
};

export function StartScreen({ joining, notice, onStart }: StartScreenProps) {
  return (
    <main>
      <h1>Campfire</h1>
      <button type="button" onClick={onStart} disabled={joining}>
        {joining ? "연결 중..." : "대화 시작"}
      </button>
      {notice && <p role="alert">{notice}</p>}
    </main>
  );
}
