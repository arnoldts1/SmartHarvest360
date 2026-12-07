import React, { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Wifi } from "lucide-react";
import { useWorkspace } from "../context/WorkspaceContext.jsx";
import { ConditionBadge, ConfirmDialog, EmptyState, ErrorNotice, Field, LoadingBlock, Modal, PageHeading, Pagination } from "../components/ui.jsx";
import { formatKigaliTime } from "../services/monitoringService.js";
import { createDevice, deleteDevice, describeError, logActivity, updateDevice } from "../services/dataService.js";

const EMPTY_FORM = {
  device_id: "",
  device_name: "",
  device_type: "ESP32-S3 + DHT22",
  sensor_type: "DHT22",
  batch_id: "",
  is_active: true,
  notes: ""
};
const PAGE_SIZE = 10;

export default function Devices() {
  const { facilityId, devices, batches, loading, error, canManage, refreshFacility, pushToast } = useWorkspace();
  const [params] = useSearchParams();
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [page, setPage] = useState(1);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(null);

  useEffect(() => {
    if (params.get("new") === "1" && canManage) {
      setEditing(null);
      setForm(EMPTY_FORM);
      setFormOpen(true);
    }
  }, [params, canManage]);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return devices.filter((device) => {
      const matches = !term || `${device.device_name} ${device.device_id}`.toLowerCase().includes(term);
      const status = String(device.device_status ?? "").toUpperCase();
      return matches && (!statusFilter || status === statusFilter);
    });
  }, [devices, search, statusFilter]);

  const pageItems = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const openCreate = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setFormError("");
    setFormOpen(true);
  };

  const openEdit = (device) => {
    setEditing(device);
    setForm({
      device_id: device.device_id,
      device_name: device.device_name ?? "",
      device_type: device.device_type ?? "ESP32-S3 + DHT22",
      sensor_type: device.sensor_type ?? "DHT22",
      batch_id: device.batch_id ?? "",
      is_active: device.is_active ?? true,
      notes: device.notes ?? ""
    });
    setFormError("");
    setFormOpen(true);
  };

  const submit = async (event) => {
    event.preventDefault();
    setFormError("");
    setBusy(true);
    try {
      if (editing) {
        await updateDevice(editing.id, {
          device_name: form.device_name,
          device_type: form.device_type,
          sensor_type: form.sensor_type,
          batch_id: form.batch_id || null,
          is_active: form.is_active,
          notes: form.notes || null
        });
        await logActivity({ facilityId, action: "device.updated", entityType: "device", entityId: editing.device_id, summary: `Device ${form.device_name} updated` });
        pushToast("Device updated.");
      } else {
        const created = await createDevice({ ...form, facility_id: facilityId });
        await logActivity({ facilityId, action: "device.created", entityType: "device", entityId: created.device_id, summary: `Device ${created.device_name} registered` });
        pushToast("Device registered.");
      }
      await refreshFacility();
      setFormOpen(false);
    } catch (submitError) {
      setFormError(describeError(submitError));
    } finally {
      setBusy(false);
    }
  };

  const confirmDelete = async () => {
    if (!confirming) return;
    setBusy(true);
    try {
      await deleteDevice(confirming.id);
      await logActivity({ facilityId, action: "device.deleted", entityType: "device", entityId: confirming.device_id, summary: `Device ${confirming.device_name} removed` });
      await refreshFacility();
      pushToast("Device removed.");
      setConfirming(null);
    } catch (deleteError) {
      pushToast(describeError(deleteError), "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeading
        eyebrow="Hardware"
        title="Devices"
        description="Register, assign and monitor the ESP32 sensor nodes reporting into this facility."
        actions={<button type="button" className="primary-button compact" onClick={openCreate} disabled={!canManage}>Register device</button>}
      />

      {error && <ErrorNotice message={error} title="Could not load devices" />}
      {!canManage && <p className="inline-note">Your role has read-only access to device management.</p>}

      <section className="filter-bar">
        <label>Search<input value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} placeholder="Device name or ID" /></label>
        <label>Status
          <select value={statusFilter} onChange={(event) => { setStatusFilter(event.target.value); setPage(1); }}>
            <option value="">All statuses</option>
            <option value="ONLINE">Online</option>
            <option value="OFFLINE">Offline</option>
            <option value="ERROR">Error</option>
          </select>
        </label>
      </section>

      <section className="panel">
        {loading ? (
          <LoadingBlock rows={4} label="Loading devices" />
        ) : filtered.length ? (
          <div className="responsive-table">
            <table>
              <thead><tr><th>Device</th><th>Type</th><th>Batch</th><th>Status</th><th>Last seen</th><th>Active</th><th>Actions</th></tr></thead>
              <tbody>
                {pageItems.map((device) => (
                  <tr key={device.id}>
                    <td>
                      <Link to={`/devices/${device.device_id}`} className="table-link"><strong>{device.device_name}</strong></Link>
                      <small>{device.device_id}</small>
                    </td>
                    <td>{device.device_type ?? "—"}</td>
                    <td>{batches.find((batch) => batch.id === device.batch_id)?.batch_name ?? "Unassigned"}</td>
                    <td>
                      <ConditionBadge
                        condition={String(device.device_status ?? "").toUpperCase() === "ONLINE" ? "normal" : "warning"}
                        label={device.device_status ?? "Unknown"}
                      />
                    </td>
                    <td>{device.last_seen_at ? formatKigaliTime(device.last_seen_at) : "Never"}</td>
                    <td>{device.is_active ? "Active" : "Inactive"}</td>
                    <td className="row-actions">
                      <Link to={`/devices/${device.device_id}`} className="text-link">Details</Link>
                      <button type="button" className="text-link" onClick={() => openEdit(device)} disabled={!canManage}>Edit</button>
                      <button type="button" className="text-link danger" onClick={() => setConfirming(device)} disabled={!canManage}>Remove</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState
            icon={<Wifi size={22} />}
            title="No devices registered"
            description="Register an ESP32-S3 sensor node to begin collecting readings."
            action={<button type="button" className="primary-button compact" onClick={openCreate} disabled={!canManage}>Register device</button>}
          />
        )}
        <Pagination page={page} pageSize={PAGE_SIZE} total={filtered.length} onChange={setPage} />
      </section>

      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? "Edit device" : "Register device"}
        description="Device credentials stay with the firmware; the app only stores the public device identity."
        footer={
          <>
            <button type="button" className="secondary-button" onClick={() => setFormOpen(false)} disabled={busy}>Cancel</button>
            <button type="submit" form="device-form" className="primary-button compact" disabled={busy}>{busy ? "Saving…" : editing ? "Save changes" : "Register device"}</button>
          </>
        }
      >
        <form id="device-form" className="form-grid" onSubmit={submit}>
          <Field label="Device name">
            <input required value={form.device_name} onChange={(event) => setForm({ ...form, device_name: event.target.value })} placeholder="e.g. Store A sensor" />
          </Field>
          <Field label="Device ID" hint={editing ? "The device ID cannot be changed." : "Must match DEVICE_ID configured in the firmware."}>
            <input value={form.device_id} disabled={Boolean(editing)} required onChange={(event) => setForm({ ...form, device_id: event.target.value })} placeholder="sh-esp32-0001" />
          </Field>
          <Field label="Device type">
            <input value={form.device_type} onChange={(event) => setForm({ ...form, device_type: event.target.value })} />
          </Field>
          <Field label="Sensor type">
            <input value={form.sensor_type} onChange={(event) => setForm({ ...form, sensor_type: event.target.value })} />
          </Field>
          <Field label="Storage batch">
            <select value={form.batch_id} onChange={(event) => setForm({ ...form, batch_id: event.target.value })}>
              <option value="">Unassigned</option>
              {batches.map((batch) => <option key={batch.id} value={batch.id}>{batch.batch_name}</option>)}
            </select>
          </Field>
          <Field label="Active">
            <select value={form.is_active ? "yes" : "no"} onChange={(event) => setForm({ ...form, is_active: event.target.value === "yes" })}>
              <option value="yes">Active</option>
              <option value="no">Inactive</option>
            </select>
          </Field>
          <Field label="Notes" className="span-2">
            <textarea rows={3} value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} />
          </Field>
          {formError && <p className="form-error span-2" role="alert">{formError}</p>}
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(confirming)}
        onClose={() => setConfirming(null)}
        onConfirm={confirmDelete}
        busy={busy}
        title="Remove device"
        confirmLabel="Remove device"
        description={confirming ? `Remove ${confirming.device_name} (${confirming.device_id})? Readings already recorded stay in history, but the device will stop reporting into this facility.` : ""}
      />
    </>
  );
}
