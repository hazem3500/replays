import { AnimatedIcon } from '@/components/animated-icon.tsx';
import { forgotten, useCarriedFilter } from '../carried-filters.ts';
import { useTimelineCollapse } from '../ribbon-collapse.ts';
import { DetailsToggle } from './VitalsStrip.tsx';
import { useDetailsOpen } from './details-pref.ts';
import { formatClock } from '../../../shared/replay.ts';

export function PerformanceControls() {
  const [blocking, setBlocking] = useCarriedFilter('performanceBlocking', false);
  const [order, setOrder] = useCarriedFilter('performanceOrder', 'worst');
  const [collapsed, toggle] = useTimelineCollapse();
  const details = useDetailsOpen();
  // oxlint-disable-next-line unicorn/no-useless-undefined -- why: this filter starts without a time range and the hook requires its initial value.
  const [range, setRange] = useCarriedFilter('performanceRange', undefined, forgotten);
  return (
    <div className="np-toolbar">
      <button type="button" className="np-chip" aria-pressed={blocking} onClick={() => setBlocking(!blocking)}>
        Blocking tasks
      </button>
      <button type="button" className="np-type" onClick={() => setOrder(order === 'worst' ? 'time' : 'worst')}>
        <AnimatedIcon name="arrow-down-up" />
        {order === 'worst' ? 'Worst first' : 'In order'}
      </button>
      {range ? (
        <button type="button" className="np-chip np-range" aria-label="Clear the time range" onClick={() => setRange(undefined)}>
          {formatClock(range.from)} to {formatClock(range.to)}
          <AnimatedIcon name="x" />
        </button>
      ) : null}
      <span className="np-spacer" />
      <DetailsToggle open={details} />
      <button
        type="button"
        className="np-icon"
        aria-label={collapsed ? 'Show timeline' : 'Hide timeline'}
        aria-pressed={!collapsed}
        onClick={toggle}
      >
        <AnimatedIcon name="chart-column" />
      </button>
    </div>
  );
}
