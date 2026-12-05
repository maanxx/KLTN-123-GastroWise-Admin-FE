'use client';

import React, { useRef, useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronRight, FileUp, Loader2, Search } from 'lucide-react';
import { Button } from '@/shared/components/ui/Button';
import { Badge } from '@/shared/components/ui/Badge';
import { apiClient } from '@/shared/lib/axios';
import { extractApiErrorMessage } from '@/shared/lib/auth';
import {
  DataQualityPreviewResponse,
  DecisionFilter,
  PREVIEW_REQUEST_TIMEOUT_MS,
  PREVIEW_SOURCES,
  RecordDecision,
  RecordReviewDecision,
  buildPreviewPayload,
  describeDecision,
  describeDuplicateScope,
  describeMatchKey,
  filterRecordDecisions,
  formatDistanceMeters,
  formatSimilarity,
  validatePreviewFile,
} from '@/shared/lib/data-quality';

const DECISION_VARIANT: Record<RecordDecision, 'success' | 'warning' | 'danger'> = {
  valid: 'success',
  review_required: 'warning',
  rejected: 'danger',
};

const FILTERS: { value: DecisionFilter; label: string }[] = [
  { value: 'all', label: 'Tất cả' },
  { value: 'valid', label: 'Hợp lệ' },
  { value: 'review_required', label: 'Cần duyệt' },
  { value: 'rejected', label: 'Bị loại' },
  { value: 'duplicates', label: 'Có trùng lặp' },
];

function SummaryCard({ label, value, tone }: { label: string; value: number | string; tone: string }) {
  return (
    <div className={`rounded-2xl border p-4 ${tone}`}>
      <div className="text-xs font-semibold uppercase tracking-wide opacity-80">{label}</div>
      <div className="mt-1 text-2xl font-extrabold">{value}</div>
    </div>
  );
}

function RecordDetails({ record }: { record: RecordReviewDecision }) {
  return (
    <div className="grid gap-4 md:grid-cols-2 text-xs text-slate-700">
      <div className="space-y-3">
        {record.reasons.length > 0 && (
          <div>
            <div className="font-bold text-slate-900 mb-1">Lý do quyết định</div>
            <ul className="list-disc pl-5 space-y-0.5">
              {record.reasons.map((reason) => (
                <li key={reason} className="font-mono">{reason}</li>
              ))}
            </ul>
          </div>
        )}
        <div>
          <div className="font-bold text-slate-900 mb-1">Lỗi theo trường</div>
          {record.fieldIssues.length === 0 ? (
            <div className="text-slate-400">Không có.</div>
          ) : (
            <table className="w-full border border-slate-200 rounded-lg overflow-hidden">
              <thead className="bg-slate-100 text-slate-600">
                <tr>
                  <th className="px-2 py-1 text-left">Trường</th>
                  <th className="px-2 py-1 text-left">Mã</th>
                  <th className="px-2 py-1 text-left">Mức</th>
                  <th className="px-2 py-1 text-left">Chi tiết</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {record.fieldIssues.map((issue, idx) => (
                  <tr key={`${issue.field}-${issue.errorCode}-${idx}`}>
                    <td className="px-2 py-1 font-mono">{issue.field}</td>
                    <td className="px-2 py-1 font-mono">{issue.errorCode}</td>
                    <td className="px-2 py-1">
                      <Badge variant={issue.severity === 'error' ? 'danger' : issue.severity === 'warning' ? 'warning' : 'info'}>
                        {issue.severity}
                      </Badge>
                    </td>
                    <td className="px-2 py-1">{issue.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        {record.missingOptionalFields.length > 0 && (
          <div>
            <div className="font-bold text-slate-900 mb-1">Thiếu trường tuỳ chọn</div>
            <div className="flex flex-wrap gap-1">
              {record.missingOptionalFields.map((field) => (
                <Badge key={field}>{field}</Badge>
              ))}
            </div>
          </div>
        )}
      </div>
      <div>
        <div className="font-bold text-slate-900 mb-1">Bản ghi trùng lặp</div>
        {record.duplicateMatches.length === 0 ? (
          <div className="text-slate-400">Không phát hiện trùng lặp.</div>
        ) : (
          <div className="space-y-2">
            {record.duplicateMatches.map((match, idx) => (
              <div
                key={`${match.matchedDocId ?? match.matchedRecordIndex ?? 'x'}-${idx}`}
                className={`rounded-xl border p-3 ${match.certainty === 'exact' ? 'border-rose-200 bg-rose-50' : 'border-amber-200 bg-amber-50'}`}
              >
                <div className="flex flex-wrap items-center gap-1.5 mb-1">
                  <Badge variant={match.certainty === 'exact' ? 'danger' : 'warning'}>
                    {match.certainty === 'exact' ? 'Trùng chính xác' : 'Nghi trùng'}
                  </Badge>
                  <Badge variant="info">{describeDuplicateScope(match.scope)}</Badge>
                  {match.matchedStatus && <Badge>{match.matchedStatus}</Badge>}
                </div>
                <div className="font-semibold text-slate-900">
                  {match.matchedName ?? (match.matchedRecordIndex !== undefined ? `Bản ghi #${match.matchedRecordIndex}` : 'Không rõ tên')}
                </div>
                {match.matchedAddress && <div className="text-slate-600">{match.matchedAddress}</div>}
                <div className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-slate-600">
                  <span>Khớp theo: {match.matchedBy.map(describeMatchKey).join(', ')}</span>
                  <span>Khoảng cách: {formatDistanceMeters(match.distanceMeters)}</span>
                  <span>Độ giống tên: {formatSimilarity(match.nameSimilarity)}</span>
                  {match.matchedDocId && <span className="font-mono">ID: {match.matchedDocId}</span>}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function PreviewPanel() {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [source, setSource] = useState<string>(PREVIEW_SOURCES[0]);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [result, setResult] = useState<DataQualityPreviewResponse | null>(null);
  const [filter, setFilter] = useState<DecisionFilter>('all');
  const [search, setSearch] = useState('');
  const [expanded, setExpanded] = useState<Set<number>>(new Set());

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const selected = event.target.files?.[0] ?? null;
    setResult(null);
    setExpanded(new Set());
    if (!selected) {
      setFile(null);
      setError(null);
      return;
    }
    const fileError = validatePreviewFile(selected);
    setError(fileError);
    setFile(fileError ? null : selected);
  };

  const handleValidate = async () => {
    if (!file) return;
    setIsLoading(true);
    setError(null);
    setResult(null);
    setExpanded(new Set());
    try {
      const rawContent = await file.text();
      const res = await apiClient.post<DataQualityPreviewResponse>(
        '/restaurants/data-quality/validate',
        buildPreviewPayload(rawContent, file.name, source),
        { timeout: PREVIEW_REQUEST_TIMEOUT_MS },
      );
      setResult(res.data);
      setFilter('all');
    } catch (err) {
      const status = (err as { response?: { status?: number } })?.response?.status;
      setError(
        status === 413
          ? 'Máy chủ từ chối tệp vì quá lớn (413). Hãy chia nhỏ tệp.'
          : extractApiErrorMessage(err, 'Không thể kiểm tra dữ liệu.'),
      );
    } finally {
      setIsLoading(false);
    }
  };

  const toggleRow = (index: number) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });
  };

  const term = search.trim().toLowerCase();
  const rows = filterRecordDecisions(result?.recordDecisions, filter).filter(
    (r) =>
      !term ||
      (r.tenQuan ?? '').toLowerCase().includes(term) ||
      (r.diaChi ?? '').toLowerCase().includes(term) ||
      (r.sourceId ?? '').toLowerCase().includes(term),
  );
  const summary = result?.decisionSummary;

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-4">
        <div className="text-sm text-slate-600">
          Kiểm tra trước tệp JSON/JSONL nhà hàng: chuẩn hoá, phát hiện trùng lặp với CSDL và trong tệp, rồi phân loại từng bản ghi.
          Đây là <strong>chạy khô</strong>: không ghi gì vào CSDL. Việc nhập dữ liệu vẫn thực hiện bằng CLI ingestion.
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">
            Nguồn dữ liệu
            <select
              value={source}
              onChange={(e) => setSource(e.target.value)}
              className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-700"
            >
              {PREVIEW_SOURCES.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </label>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,.jsonl,application/json"
            onChange={handleFileChange}
            className="hidden"
            data-testid="preview-file-input"
          />
          <Button variant="outline" icon={<FileUp className="h-4 w-4" />} onClick={() => fileInputRef.current?.click()}>
            {file ? file.name : 'Chọn tệp .json / .jsonl'}
          </Button>
          <Button
            onClick={handleValidate}
            disabled={!file || isLoading}
            icon={isLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : undefined}
          >
            {isLoading ? 'Đang kiểm tra...' : 'Kiểm tra dữ liệu'}
          </Button>
          <span className="text-xs text-slate-400">Tối đa 2 MB, 5.000 bản ghi.</span>
        </div>
        {error && (
          <div role="alert" className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
            <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" /> {error}
          </div>
        )}
      </div>

      {result && (
        <>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="font-semibold text-slate-700">Kết quả:</span>
            <Badge
              variant={
                result.validationStatus === 'PASSED'
                  ? 'success'
                  : result.validationStatus === 'FAILED'
                    ? 'danger'
                    : 'warning'
              }
            >
              {result.validationStatus ?? 'UNKNOWN'}
            </Badge>
            {result.batchId && <span className="text-xs text-slate-500 font-mono">batch: {result.batchId}</span>}
            {result.source && <span className="text-xs text-slate-500">nguồn: {result.source}</span>}
          </div>

          {summary && (
            <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
              <SummaryCard label="Hợp lệ" value={summary.valid} tone="border-emerald-200 bg-emerald-50 text-emerald-800" />
              <SummaryCard label="Cần duyệt" value={summary.reviewRequired} tone="border-amber-200 bg-amber-50 text-amber-800" />
              <SummaryCard label="Bị loại" value={summary.rejected} tone="border-rose-200 bg-rose-50 text-rose-800" />
              <SummaryCard label="Trùng chính xác" value={summary.exactDuplicates} tone="border-orange-200 bg-orange-50 text-orange-800" />
              <SummaryCard label="Nghi trùng" value={summary.suspectedDuplicates} tone="border-slate-200 bg-white text-slate-800" />
            </div>
          )}

          {result.duplicateLookup && (
            <div className="text-xs text-slate-500">
              Đã so sánh với {result.duplicateLookup.existingRestaurantsCompared} quán trong CSDL, bán kính nghi trùng{' '}
              {result.duplicateLookup.nearbyRadiusMeters} m.
              {result.duplicateLookup.truncated && (
                <span className="ml-2 font-semibold text-amber-700">
                  Kết quả tra cứu bị giới hạn: có thể còn bản ghi trùng chưa được liệt kê.
                </span>
              )}
            </div>
          )}

          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm">
            <div className="flex flex-col md:flex-row gap-3 md:items-center justify-between p-4 border-b border-slate-100">
              <div className="flex flex-wrap gap-1.5">
                {FILTERS.map((f) => (
                  <button
                    key={f.value}
                    onClick={() => setFilter(f.value)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                      filter === f.value
                        ? 'bg-primary-600 text-white border-primary-600'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {f.label} ({filterRecordDecisions(result.recordDecisions, f.value).length})
                  </button>
                ))}
              </div>
              <div className="relative w-full md:w-72">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Tìm theo tên, địa chỉ, ID nguồn..."
                  className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
                />
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm text-slate-600">
                <thead className="bg-slate-50 text-xs font-bold uppercase text-slate-700">
                  <tr>
                    <th className="px-4 py-3 w-8" />
                    <th className="px-4 py-3">#</th>
                    <th className="px-4 py-3">Nhà hàng</th>
                    <th className="px-4 py-3">Quyết định</th>
                    <th className="px-4 py-3">Hành động dự kiến</th>
                    <th className="px-4 py-3">Lỗi / Trùng</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rows.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-10 text-center text-slate-400">Không có bản ghi phù hợp.</td>
                    </tr>
                  ) : (
                    rows.map((record) => {
                      const isOpen = expanded.has(record.recordIndex);
                      return (
                        <React.Fragment key={record.recordIndex}>
                          <tr className="hover:bg-slate-50 cursor-pointer" onClick={() => toggleRow(record.recordIndex)}>
                            <td className="px-4 py-3 text-slate-400">
                              {isOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                            </td>
                            <td className="px-4 py-3 font-mono text-xs">{record.recordIndex}</td>
                            <td className="px-4 py-3">
                              <div className="font-semibold text-slate-900">{record.tenQuan || '(không có tên)'}</div>
                              <div className="text-xs text-slate-500">{record.diaChi || '(không có địa chỉ)'}</div>
                              {record.sourceId && <div className="text-[11px] text-slate-400 font-mono">{record.sourceId}</div>}
                            </td>
                            <td className="px-4 py-3">
                              <Badge variant={DECISION_VARIANT[record.decision] ?? 'default'}>
                                {describeDecision(record.decision)}
                              </Badge>
                            </td>
                            <td className="px-4 py-3 font-mono text-xs">{record.plannedAction}</td>
                            <td className="px-4 py-3 text-xs">
                              {record.fieldIssues.length} lỗi · {record.duplicateMatches.length} trùng
                            </td>
                          </tr>
                          {isOpen && (
                            <tr className="bg-slate-50/60">
                              <td colSpan={6} className="px-6 py-4">
                                <RecordDetails record={record} />
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
