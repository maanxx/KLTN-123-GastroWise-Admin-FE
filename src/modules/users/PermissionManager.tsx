'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { apiClient } from '@/shared/lib/axios';
import { extractApiErrorMessage, isForbiddenError } from '@/shared/lib/auth';
import {
  PermissionManagerDialog,
  type PermissionDialogStatus,
} from './PermissionManagerDialog';
import {
  buildPermissionsPayload,
  compareWithLocalCatalog,
  groupPermissionCatalog,
  parsePermissionCatalog,
  setGroupPermissions,
  sortByCatalog,
  togglePermission,
} from './permission-editor';

export interface PermissionTarget {
  id: string;
  name: string;
  email?: string;
}

interface PermissionManagerProps {
  target: PermissionTarget;
  onClose: () => void;
  onSaved: (permissions: string[]) => void;
}

function catalogWarningOf(catalog: readonly string[]): string | null {
  const { unknownToPortal, missingOnServer } = compareWithLocalCatalog(catalog);
  if (unknownToPortal.length === 0 && missingOnServer.length === 0) {
    return null;
  }
  const parts: string[] = [];
  if (unknownToPortal.length > 0) {
    parts.push(`quyền mới Portal chưa biết: ${unknownToPortal.join(', ')}`);
  }
  if (missingOnServer.length > 0) {
    parts.push(`quyền Portal có nhưng máy chủ không còn: ${missingOnServer.join(', ')}`);
  }
  return `Danh mục quyền của máy chủ khác bản của Portal (${parts.join('; ')}). Danh sách bên dưới theo máy chủ; một số màn hình có thể chưa dùng các quyền mới.`;
}

/** Super Admin only: view and replace an admin account's permissions. */
export function PermissionManager({ target, onClose, onSaved }: PermissionManagerProps) {
  const [status, setStatus] = useState<PermissionDialogStatus>('loading');
  const [catalog, setCatalog] = useState<string[]>([]);
  const [initial, setInitial] = useState<string[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    setStatus('loading');
    setErrorMessage(null);
    setSuccessMessage(null);
    try {
      const [catalogRes, userRes] = await Promise.all([
        apiClient.get('/admin/permissions'),
        apiClient.get(`/users/${encodeURIComponent(target.id)}`),
      ]);
      const serverCatalog = parsePermissionCatalog(catalogRes.data);
      const stored = Array.isArray(userRes.data?.permissions) ? userRes.data.permissions : [];
      const current = sortByCatalog(stored, serverCatalog);
      setCatalog(serverCatalog);
      setInitial(current);
      setSelected(current);
      setStatus('ready');
    } catch (error) {
      setErrorMessage(extractApiErrorMessage(error, 'Không thể tải danh mục quyền.'));
      setStatus(isForbiddenError(error) ? 'forbidden' : 'error');
    }
  }, [target.id]);

  useEffect(() => {
    load();
  }, [load]);

  const save = async () => {
    setStatus('saving');
    setErrorMessage(null);
    setSuccessMessage(null);
    try {
      const res = await apiClient.patch(
        `/users/${encodeURIComponent(target.id)}/permissions`,
        buildPermissionsPayload(selected, catalog),
      );
      const saved = sortByCatalog(
        Array.isArray(res.data?.permissions) ? res.data.permissions : [],
        catalog,
      );
      setInitial(saved);
      setSelected(saved);
      setSuccessMessage(
        saved.length > 0
          ? `Đã lưu ${saved.length} quyền. Có hiệu lực ở request kế tiếp của tài khoản.`
          : 'Đã thu hồi toàn bộ quyền.',
      );
      setStatus('ready');
      onSaved(saved);
    } catch (error) {
      setErrorMessage(extractApiErrorMessage(error, 'Không thể lưu quyền.'));
      setStatus(isForbiddenError(error) ? 'forbidden' : 'error');
    }
  };

  const groups = groupPermissionCatalog(catalog);

  return (
    <PermissionManagerDialog
      targetName={target.name}
      targetEmail={target.email}
      status={status}
      catalog={catalog}
      initial={initial}
      selected={selected}
      errorMessage={errorMessage}
      successMessage={successMessage}
      catalogWarning={catalogWarningOf(catalog)}
      onToggle={(permission, enabled) => {
        setSuccessMessage(null);
        setSelected((prev) => togglePermission(prev, permission, enabled, catalog));
      }}
      onToggleGroup={(module, enabled) => {
        const group = groups.find((g) => g.module === module);
        if (!group) return;
        setSuccessMessage(null);
        setSelected((prev) => setGroupPermissions(prev, group, enabled, catalog));
      }}
      onSave={save}
      onRetry={catalog.length > 0 ? save : load}
      onClose={onClose}
    />
  );
}
