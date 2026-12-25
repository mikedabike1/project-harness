import { ArrowLeftIcon } from './MetaBadges';

interface DrillBackRailProps {
  label: string;
  onClick: () => void;
}

export function DrillBackRail({ label, onClick }: DrillBackRailProps) {
  return (
    <button
      type="button"
      className="drill-side-back"
      onClick={onClick}
      aria-label={label}
      title={label}
    >
      <ArrowLeftIcon />
    </button>
  );
}
