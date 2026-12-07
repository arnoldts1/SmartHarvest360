import React, { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Package, Plus } from "lucide-react";
import { useWorkspace } from "../context/WorkspaceContext.jsx";
import { ConfirmDialog, EmptyState, ErrorNotice, Field, LoadingBlock, Modal, PageHeading } from "../components/ui.jsx";
import { CROP_TYPES, createBatch, describeError, logActivity, updateBatch } from "../services/dataService.js";

const EMPTY_FORM = {
  batch_name: "",
  batch_code: "",
  crop_type: "Maize",
  crop_variety: "",
  quantity_kg: "",
  storage_start_date: new Date().toISOString().slice(0, 10),
  batch_status: "ACTIVE",
  notes: ""
};

export default function Batches() {
  const { facilityId, batches, devices, loading, error, canManage, refreshFacility, pushToast } = useWorkspace();
  const [params] = useSearchParams();
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);
  const [archiving, setArchiving] = useState(null);

  useEffect(() => {
    if (params.get("new") === "1" && canManage) {
      setEditing(null);
      setForm(EMPTY_FORM);
      setFormOpen(true);
    }
  }, [params, canManage]);

  const openCreate = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setFormError("");
    setFormOpen(true);
  };

  const openEdit = (batch) => {
    setEditing(batch);
    setForm({
      batch_name: batch.batch_name ?? "",
      batch_code: batch.batch_code ?? "",
      crop_type: batch.crop_type ?? "Maize",
      crop_variety: batch.crop_variety ?? "",
      quantity_kg: batch.quantity_kg ?? "",
      storage_start_date: batch.storage_start_date ?? "",
      batch_status: batch.batch_status ?? "ACTIVE",
      notes: batch.notes ?? ""
    });
    setFormError("");
    setFormOpen(true);
  };

  const submit = async (event) => {
    event.preventDefault();
    setFormError("");
    setBusy(true);
    try {
      const payload = {
        batch_name: form.batch_name,
        batch_code: form.batch_code || null,
        crop_type: form.crop_type,
        crop_variety: form.crop_variety || null,
        quantity_kg: form.quantity_kg,
        storage_start_date: form.storage_start_date || null,
        batch_status: form.batch_status,
        notes: form.notes || null
      };
      if (editing) {
        await updateBatch(editing.id, payload);
        await logActivity({ facilityId, action: "batch.updated", entityType: "batch", entityId: editing.id, summary: `Batch ${form.batch_name} updated` });
        pushToast("Batch updated.");
      } else {
        const created = await createBatch({ ...payload, facility_id: facilityId });
        await logActivity({ facilityId, action: "batch.created", entityType: "batch", entityId: created.id, summary: `Batch ${created.batch_name} created` });
        pushToast("Storage batch created.");
      }
      await refreshFacility();
      setFormOpen(false);
    } catch (submitError) {
      setFormError(describeError(submitError));
    } finally {
      setBusy(false);
    }
  };

  const confirmArchive = async () => {
    if (!archiving) return;
    setBusy(true);
    try {
      await updateBatch(archiving.id, { batch_status: "ARCHIVED", completed_at: new Date().toISOString() });
      await logActivity({ facilityId, action: "batch.archived", entityType: "batch", entityId: archiving.id, summary: `Batch ${archiving.batch_name} archived` });
      await refreshFacility();
      pushToast("Batch archived.");
      setArchiving(null);
    } catch (archiveError) {
      pushToast(describeError(archiveError), "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeading
        eyebrow="Inventory"
        title="Storage batches"
        actions={<button type="button" className="primary-button compact" onClick={() => { setEditing(null); setForm(EMPTY_FORM); setFormOpen(true); }} disabled={!canManage}><Plus size={15} />Create batch</button>}
        description="Track stored produce, its monitoring devices and current condition."
      />

      {error && <ErrorNotice message={error} title="Could not load storage batches" />}
      {!canManage && <p className="inline-note">Your role has read-only access to storage batches.</p>}

      {loading ? (
        <LoadingBlock rows={4} label="Loading storage batches" />
      ) : batches.length ? (
        <div className="batch-grid">
          {batches.map((batch) => {
            const assigned = devices.filter((device) => device.batch_id === batch.id);
            return (
              <article key={batch.id} className="batch-card">
                <span className="batch-crop">{batch.crop_type ?? "Crop"} {batch.batch_code ? `· ${batch.batch_code}` : ""}</span>
                <h3>{batch.batch_name}</h3>
                <strong>{batch.quantity_kg === null || batch.quantity_kg === undefined ? "—" : Number(batch.quantity_kg).toLocaleString()} <small>kg</small></strong>
                <em>{String(batch.batch_status ?? "ACTIVE")}</em>
                <small className="batch-meta">{assigned.length} device(s) · {batch.storage_start_date ?? "no start date"}</small>
                <div className="row-actions">
                  <Link className="text-link" to={`/batches/${batch.id}`}>Details</Link>
                  <button type="button" className="text-link" onClick={() => openEdit(batch)} disabled={!canManage}>Edit</button>
                  {String(batch.batch_status ?? "").toUpperCase() !== "ARCHIVED" && (
                    <button type="button" className="text-link danger" onClick={() => setArchiving(batch)} disabled={!canManage}>Archive</button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <EmptyState
          icon={<Package size={22} />}
          title="No storage batches yet"
          description="Record the produce currently stored in this facility to link it with sensor readings."
          action={<button type="button" className="primary-button compact" onClick={() => { setEditing(null); setForm(EMPTY_FORM); setFormOpen(true); }} disabled={!canManage}>Create batch</button>}
        />
      )}

      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? "Edit storage batch" : "Create storage batch"}
        description="Quantities are recorded in kilograms."
        footer={
          <>
            <button type="button" className="secondary-button" onClick={() => setFormOpen(false)} disabled={busy}>Cancel</button>
            <button type="submit" form="batch-form" className="primary-button compact" disabled={busy}>{busy ? "Saving…" : editing ? "Save changes" : "Create batch"}</button>
          </>
        }
      >
        <form id="batch-form" className="form-grid" onSubmit={submit}>
          <Field label="Batch name">
            <input required value={form.batch_name} onChange={(event) => setForm({ ...form, batch_name: event.target.value })} placeholder="e.g. Maize lot 2026-01" />
          </Field>
          <Field label="Batch number">
            <input value={form.batch_code} onChange={(event) => setForm({ ...form, batch_code: event.target.value })} placeholder="e.g. MZ-2026-01" />
          </Field>
          <Field label="Crop type">
            <select value={form.crop_type} onChange={(event) => setForm({ ...form, crop_type: event.target.value })}>
              {CROP_TYPES.map((crop) => <option key={crop}>{crop}</option>)}
            </select>
          </Field>
          <Field label="Variety">
            <input value={form.crop_variety} onChange={(event) => setForm({ ...form, crop_variety: event.target.value })} />
          </Field>
          <Field label="Quantity (kg)">
            <input type="number" min="0" step="0.1" required value={form.quantity_kg} onChange={(event) => setForm({ ...form, quantity_kg: event.target.value })} />
          </Field>
          <Field label="Storage start date">
            <input type="date" value={form.storage_start_date} onChange={(event) => setForm({ ...form, storage_start_date: event.target.value })} />
          </Field>
          <Field label="Status">
            <select value={form.batch_status} onChange={(event) => setForm({ ...form, batch_status: event.target.value })}>
              <option value="ACTIVE">Active</option>
              <option value="COMPLETED">Completed</option>
              <option value="PLANNED">Planned</option>
              <option value="ARCHIVED">Archived</option>
            </select>
          </Field>
          <Field label="Notes" className="span-2">
            <textarea rows={3} value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} />
          </Field>
          {formError && <p className="form-error span-2" role="alert">{formError}</p>}
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(archiving)}
        onClose={() => setArchiving(null)}
        onConfirm={confirmArchive}
        busy={busy}
        title="Archive storage batch"
        confirmLabel="Archive batch"
        description={archiving ? `Archive ${archiving.batch_name}? Historical readings stay available, but the batch is closed for new monitoring.` : ""}
      />
    </>
  );
}
