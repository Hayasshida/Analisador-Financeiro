import type { MonthlyLimitStatus } from "../packages/finance-app";

interface GoalProgressBarProps {
  readonly label: string;
  readonly percent: number;
  readonly tone?: MonthlyLimitStatus;
}

export function GoalProgressBar({
  label,
  percent,
  tone = "ok",
}: GoalProgressBarProps) {
  const barWidth = Math.min(100, Math.max(0, percent));

  return (
    <div
      className="goal-progress-track"
      role="progressbar"
      aria-label={`Progresso de ${label}`}
      aria-valuenow={Math.round(percent)}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div
        className={`goal-progress-bar goal-progress-bar--${tone}`}
        style={{ width: `${barWidth}%` }}
      />
    </div>
  );
}
