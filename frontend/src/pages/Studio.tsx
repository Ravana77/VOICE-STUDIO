import { Link } from "react-router-dom";
import { IconWave } from "../components/Icons";
import { EmptyState, PageHeader } from "../components/ui";

export default function Studio() {
  return (
    <div className="page">
      <PageHeader title="Studio" subtitle="Pick a saved voice, type your text and generate speech." />
      <div className="card">
        <EmptyState
          icon={<IconWave />}
          title="Add a voice to start generating"
          action={<Link className="btn btn-primary" to="/record">Add a voice</Link>}
        >
          The studio needs at least one saved voice and a speech model. Both are added in the next development steps.
        </EmptyState>
      </div>
    </div>
  );
}
