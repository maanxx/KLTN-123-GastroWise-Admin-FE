import React from 'react';
import { AlertCircle, Inbox, Lock } from 'lucide-react';
import { describeMetricState, type Metric } from '@/shared/lib/insights';

/** Value of a metric, or its explicit state (loading / empty / error / forbidden). Never a stand-in number. */
export function MetricValue<T>({
  metric,
  render,
  className = '',
}: {
  metric: Metric<T>;
  render: (value: T) => React.ReactNode;
  className?: string;
}) {
  if (metric.state === 'ok') return <>{render(metric.value)}</>;
  if (metric.state === 'loading') {
    return <span className={`inline-block w-16 h-6 bg-slate-100 animate-pulse rounded-lg align-middle ${className}`} />;
  }
  return <span className={`text-sm font-semibold text-slate-400 ${className}`}>—</span>;
}

/** One-line explanation shown under or in place of a metric that is not available. */
export function MetricNotice({ metric, className = '' }: { metric: Metric<unknown>; className?: string }) {
  if (metric.state === 'ok' || metric.state === 'loading') return null;
  const Icon = metric.state === 'error' ? AlertCircle : metric.state === 'forbidden' ? Lock : Inbox;
  const tone =
    metric.state === 'error' ? 'text-rose-600' : metric.state === 'forbidden' ? 'text-amber-700' : 'text-slate-500';
  return (
    <span data-metric-state={metric.state} className={`text-[11px] font-medium flex items-center gap-1 ${tone} ${className}`}>
      <Icon className="w-3 h-3 shrink-0" />
      {describeMetricState(metric)}
    </span>
  );
}
