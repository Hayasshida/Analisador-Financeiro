import type {
  DashboardCategoryBreakdownItem,
  DashboardMonthlyEvolutionPoint,
  DashboardPersonBreakdownItem,
} from "../packages/finance-app";
import { formatCentsAsBrl } from "./brl";
import { formatReferenceMonthShortPtBr } from "./dates";
import { formatPercentPtBr } from "./percent";

const CATEGORY_PALETTE = [
  "#0f766e",
  "#2563eb",
  "#d97706",
  "#dc2626",
  "#7c3aed",
  "#0891b2",
  "#65a30d",
  "#db2777",
] as const;

const UNASSIGNED_COLOR = "#64748b";

function getCategoryColor(
  item: DashboardCategoryBreakdownItem,
  index: number,
): string {
  if (item.categoryId === null) {
    return UNASSIGNED_COLOR;
  }
  return CATEGORY_PALETTE[index % CATEGORY_PALETTE.length]!;
}

function getPersonColor(
  item: DashboardPersonBreakdownItem,
  index: number,
): string {
  if (item.personId === null) {
    return UNASSIGNED_COLOR;
  }
  return CATEGORY_PALETTE[index % CATEGORY_PALETTE.length]!;
}

function formatEntryCountPtBr(count: number): string {
  return count === 1 ? "1 lançamento" : `${count} lançamentos`;
}

function formatCompactAxisBrl(cents: number): string {
  const reais = cents / 100;
  if (reais >= 1_000_000) {
    return `R$ ${(reais / 1_000_000).toFixed(1).replace(".", ",")}M`;
  }
  if (reais >= 1_000) {
    const thousands = reais / 1_000;
    const formatted = Number.isInteger(thousands)
      ? String(thousands)
      : thousands.toFixed(1).replace(".", ",");
    return `R$ ${formatted}k`;
  }
  return `R$ ${Math.round(reais)}`;
}

interface CategoryBreakdownChartProps {
  readonly items: readonly DashboardCategoryBreakdownItem[];
  readonly totalExpensesCents: number;
}

export function CategoryBreakdownChart({
  items,
  totalExpensesCents,
}: CategoryBreakdownChartProps) {
  const radius = 64;
  const circumference = 2 * Math.PI * radius;

  const segments = (() => {
    let accumulatedRatio = 0;
    return items.map((item, index) => {
      const ratio =
        totalExpensesCents > 0 ? item.totalCents / totalExpensesCents : 0;
      const strokeLength = ratio * circumference;
      const offset = -accumulatedRatio * circumference;
      accumulatedRatio += ratio;
      return {
        key: item.categoryId ?? "__uncategorized__",
        color: getCategoryColor(item, index),
        strokeLength,
        offset,
      };
    });
  })();

  return (
    <section className="panel" aria-labelledby="dashboard-category-heading">
      <div className="panel-header panel-header--spread">
        <div className="panel-header-title">
          <h2 id="dashboard-category-heading">Gastos por Categoria</h2>
          <span className="count-pill">{items.length}</span>
        </div>
      </div>

      {items.length === 0 ? (
        <p className="muted-text">
          Nenhuma despesa registrada neste Mês Financeiro para os filtros
          selecionados.
        </p>
      ) : (
        <div className="dashboard-donut-layout">
          <div className="dashboard-donut-figure" aria-hidden="true">
            <svg viewBox="0 0 180 180" className="dashboard-donut-svg">
              <circle
                cx="90"
                cy="90"
                r={radius}
                fill="none"
                stroke="#e2e8f0"
                strokeWidth="22"
              />
              {segments.map((segment) => (
                <circle
                  key={segment.key}
                  cx="90"
                  cy="90"
                  r={radius}
                  fill="none"
                  stroke={segment.color}
                  strokeWidth="22"
                  strokeDasharray={`${segment.strokeLength} ${circumference}`}
                  strokeDashoffset={segment.offset}
                  transform="rotate(-90 90 90)"
                />
              ))}
            </svg>
            <div className="dashboard-donut-center">
              <span className="dashboard-donut-center-label">Total</span>
              <strong className="dashboard-donut-center-value">
                {formatCentsAsBrl(totalExpensesCents)}
              </strong>
            </div>
          </div>

          <ul
            className="breakdown-list"
            aria-label="Gastos por Categoria"
          >
            {items.map((item, index) => {
              const color = getCategoryColor(item, index);
              const barWidth = Math.min(100, Math.max(0, item.sharePercent));
              return (
                <li
                  key={item.categoryId ?? "__uncategorized__"}
                  className="breakdown-item"
                >
                  <div className="breakdown-item-row">
                    <div className="breakdown-label-group">
                      <span
                        className="breakdown-swatch"
                        style={{ backgroundColor: color }}
                        aria-hidden="true"
                      />
                      <span className="breakdown-name">
                        {item.categoryName}
                      </span>
                      <span className="breakdown-count">
                        {formatEntryCountPtBr(item.entriesCount)}
                      </span>
                    </div>
                    <div className="breakdown-values">
                      <strong>{formatCentsAsBrl(item.totalCents)}</strong>
                      <span className="breakdown-percent">
                        {formatPercentPtBr(item.sharePercent)}
                      </span>
                    </div>
                  </div>
                  <div className="breakdown-bar-track" aria-hidden="true">
                    <div
                      className="breakdown-bar-fill"
                      style={{ width: `${barWidth}%`, backgroundColor: color }}
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}

interface PersonBreakdownChartProps {
  readonly items: readonly DashboardPersonBreakdownItem[];
}

export function PersonBreakdownChart({ items }: PersonBreakdownChartProps) {
  return (
    <section className="panel" aria-labelledby="dashboard-person-heading">
      <div className="panel-header panel-header--spread">
        <div className="panel-header-title">
          <h2 id="dashboard-person-heading">Gastos por Pessoa</h2>
          <span className="count-pill">{items.length}</span>
        </div>
      </div>

      {items.length === 0 ? (
        <p className="muted-text">
          Nenhuma despesa registrada neste Mês Financeiro para os filtros
          selecionados.
        </p>
      ) : (
        <ul className="breakdown-list" aria-label="Gastos por Pessoa">
          {items.map((item, index) => {
            const color = getPersonColor(item, index);
            const barWidth = Math.min(100, Math.max(0, item.sharePercent));
            return (
              <li
                key={item.personId ?? "__unassigned__"}
                className="breakdown-item"
              >
                <div className="breakdown-item-row">
                  <div className="breakdown-label-group">
                    <span
                      className="breakdown-swatch"
                      style={{ backgroundColor: color }}
                      aria-hidden="true"
                    />
                    <span className="breakdown-name">{item.personName}</span>
                    {item.personId === null && (
                      <span className="pending-badge">Sem atribuição</span>
                    )}
                    <span className="breakdown-count">
                      {formatEntryCountPtBr(item.entriesCount)}
                    </span>
                  </div>
                  <div className="breakdown-values">
                    <strong>{formatCentsAsBrl(item.totalCents)}</strong>
                    <span className="breakdown-percent">
                      {formatPercentPtBr(item.sharePercent)}
                    </span>
                  </div>
                </div>
                <div className="breakdown-bar-track" aria-hidden="true">
                  <div
                    className="breakdown-bar-fill"
                    style={{ width: `${barWidth}%`, backgroundColor: color }}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

interface MonthlyEvolutionChartProps {
  readonly points: readonly DashboardMonthlyEvolutionPoint[];
  readonly selectedReferenceMonth: string;
}

export function MonthlyEvolutionChart({
  points,
  selectedReferenceMonth,
}: MonthlyEvolutionChartProps) {
  const maxCents = points.reduce(
    (max, point) => Math.max(max, point.incomeCents, point.expensesCents),
    0,
  );
  const scaleMax = maxCents > 0 ? maxCents : 100_000;

  const chartWidth = 640;
  const chartHeight = 220;
  const padLeft = 72;
  const padRight = 18;
  const padTop = 18;
  const padBottom = 34;
  const plotWidth = chartWidth - padLeft - padRight;
  const plotHeight = chartHeight - padTop - padBottom;
  const groupWidth = points.length > 0 ? plotWidth / points.length : plotWidth;
  const barWidth = Math.min(24, Math.max(12, Math.floor(groupWidth * 0.26)));
  const barGap = 6;

  const yTicks = [0, 0.5, 1];

  return (
    <section className="panel" aria-labelledby="dashboard-evolution-heading">
      <div className="panel-header panel-header--spread">
        <div className="panel-header-title">
          <h2 id="dashboard-evolution-heading">
            Evolução: Receitas vs Despesas (últimos 6 Meses Financeiros)
          </h2>
        </div>

        <div className="evolution-legend" aria-hidden="true">
          <span className="evolution-legend-item">
            <span className="evolution-swatch evolution-swatch--income" />
            Receitas
          </span>
          <span className="evolution-legend-item">
            <span className="evolution-swatch evolution-swatch--expense" />
            Despesas
          </span>
        </div>
      </div>

      <div className="evolution-chart-wrap">
        <svg
          viewBox={`0 0 ${chartWidth} ${chartHeight}`}
          className="evolution-chart-svg"
          role="img"
          aria-label="Gráfico de evolução de Receitas e Despesas nos últimos 6 Meses Financeiros"
        >
          {yTicks.map((ratio) => {
            const y = padTop + plotHeight * (1 - ratio);
            const valueCents = Math.round(scaleMax * ratio);
            return (
              <g key={ratio}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={chartWidth - padRight}
                  y2={y}
                  stroke="#e2e8f0"
                  strokeWidth="1"
                />
                <text
                  x={padLeft - 8}
                  y={y + 4}
                  textAnchor="end"
                  fontSize="11"
                  fill="#64748b"
                >
                  {formatCompactAxisBrl(valueCents)}
                </text>
              </g>
            );
          })}

          {points.map((point, index) => {
            const groupX = padLeft + index * groupWidth;
            const centerX = groupX + groupWidth / 2;
            const incomeHeight =
              maxCents > 0 ? (point.incomeCents / scaleMax) * plotHeight : 0;
            const expenseHeight =
              maxCents > 0 ? (point.expensesCents / scaleMax) * plotHeight : 0;
            const incomeX = centerX - barWidth - barGap / 2;
            const expenseX = centerX + barGap / 2;
            const baseY = padTop + plotHeight;
            const isSelected = point.referenceMonth === selectedReferenceMonth;
            const shortLabel = formatReferenceMonthShortPtBr(
              point.referenceMonth,
            );

            return (
              <g key={point.referenceMonth}>
                {isSelected && (
                  <rect
                    x={groupX + 4}
                    y={padTop - 4}
                    width={groupWidth - 8}
                    height={plotHeight + 8}
                    rx="6"
                    fill="#f0fdfa"
                  />
                )}
                <rect
                  x={incomeX}
                  y={baseY - incomeHeight}
                  width={barWidth}
                  height={Math.max(incomeHeight, point.incomeCents > 0 ? 2 : 0)}
                  rx="4"
                  fill="#0f766e"
                >
                  <title>{`${shortLabel} — Receitas: ${formatCentsAsBrl(point.incomeCents)}`}</title>
                </rect>
                <rect
                  x={expenseX}
                  y={baseY - expenseHeight}
                  width={barWidth}
                  height={Math.max(
                    expenseHeight,
                    point.expensesCents > 0 ? 2 : 0,
                  )}
                  rx="4"
                  fill="#dc2626"
                >
                  <title>{`${shortLabel} — Despesas: ${formatCentsAsBrl(point.expensesCents)}`}</title>
                </rect>
                <text
                  x={centerX}
                  y={chartHeight - 10}
                  textAnchor="middle"
                  fontSize="11"
                  fontWeight={isSelected ? "700" : "500"}
                  fill={isSelected ? "#0f766e" : "#475569"}
                >
                  {shortLabel}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      <ol
        className="evolution-summary-grid"
        aria-label="Série dos últimos 6 Meses Financeiros"
      >
        {points.map((point) => {
          const isSelected = point.referenceMonth === selectedReferenceMonth;
          return (
            <li
              key={point.referenceMonth}
              className={
                isSelected
                  ? "evolution-month-card evolution-month-card--selected"
                  : "evolution-month-card"
              }
            >
              <strong className="evolution-month-label">
                {formatReferenceMonthShortPtBr(point.referenceMonth)}
              </strong>
              <dl className="evolution-month-metrics">
                <div>
                  <dt>Receitas</dt>
                  <dd className="metric-positive">
                    {formatCentsAsBrl(point.incomeCents)}
                  </dd>
                </div>
                <div>
                  <dt>Despesas</dt>
                  <dd className="metric-negative">
                    {formatCentsAsBrl(point.expensesCents)}
                  </dd>
                </div>
                <div>
                  <dt>Resultado</dt>
                  <dd
                    className={
                      point.netResultCents < 0
                        ? "metric-negative"
                        : "metric-positive"
                    }
                  >
                    {formatCentsAsBrl(point.netResultCents)}
                  </dd>
                </div>
              </dl>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
