type WaitingScreenProps = {
  onCancel: () => void;
};

export function WaitingScreen({ onCancel }: WaitingScreenProps) {
  return (
    <main>
      <p>상대를 찾고 있어요...</p>
      <button type="button" onClick={onCancel}>
        취소
      </button>
    </main>
  );
}
