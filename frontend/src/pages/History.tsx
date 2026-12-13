import { IconHistory } from "../components/Icons";
import { EmptyState, PageHeader } from "../components/ui";

export default function History() {
  return (
    <div className="page">
      <PageHeader title="History" subtitle="Every clip you generate, ready to play, rename, download or delete." />
      <div className="card">
        <EmptyState icon={<IconHistory />} title="Nothing generated yet">
          Clips you make in the Studio will appear here.
        </EmptyState>
      </div>
    </div>
  );
}
