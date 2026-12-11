export function FirstLaunch({ onChooseFile }: { onChooseFile: () => void }) {
  return (
    <div className="p-8">
      <h1>Drop your first statement here</h1>
      <button onClick={onChooseFile}>Choose file</button>
    </div>
  );
}
