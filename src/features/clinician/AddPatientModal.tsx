import { useRef, useState, type ChangeEvent, type FormEvent } from "react";
import Icon from "../../components/Icon";
import Modal from "../../components/Modal";
import { parseMemoGraphJson, type MemoGraph } from "../workspace/memoHelpers";
import { withKhun } from "../../lib/labels";
import type { NewPatientInput } from "../../types";

export default function AddPatientModal({ onSave, onClose }: { onSave: (input: NewPatientInput) => Promise<unknown>; onClose: () => void }) {
  const [name, setName] = useState("");
  const [age, setAge] = useState("");
  const [occupation, setOccupation] = useState("");
  const [memoGraph, setMemoGraph] = useState<MemoGraph>();
  const [importFileName, setImportFileName] = useState("");
  const [importError, setImportError] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const importGraph = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setImportFileName(file.name);
    setMemoGraph(undefined);
    setImportError("");
    if (file.size > 10 * 1024 * 1024) return setImportError("JSON file must be 10 MB or smaller.");
    try {
      setMemoGraph(parseMemoGraphJson(await file.text()));
    } catch (cause) {
      setImportError(cause instanceof Error ? cause.message : "Could not read this MEMO result file.");
    }
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const years = Number(age);
    if (!name.trim()) return setError("กรุณากรอกชื่อ");
    if (!years || years < 1 || years > 120) return setError("กรุณากรอกอายุให้ถูกต้อง");
    if (importFileName && !memoGraph) return;
    setSaving(true);
    await onSave({ name: withKhun(name.trim()), age: years, occupation: occupation.trim() || "ไม่ระบุอาชีพ", ...(memoGraph ? { memoGraph } : {}) });
    setSaving(false);
  };
  return (
    <Modal title="เพิ่มผู้รับคำปรึกษา" subtitle="ข้อมูลพื้นฐานสำหรับเปิดเคสใหม่" onClose={onClose}>
      <form className="modal-body" onSubmit={submit} noValidate>
        <div className="field"><label className="field-label" htmlFor="pt-name">ชื่อเล่น</label><input id="pt-name" autoFocus value={name} placeholder="เช่น บี" onChange={(event) => { setName(event.target.value); setError(""); }} /></div>
        <div className="field-row">
          <div className="field"><label className="field-label" htmlFor="pt-age">อายุ</label><input id="pt-age" type="number" min={1} max={120} value={age} onChange={(event) => { setAge(event.target.value); setError(""); }} /></div>
          <div className="field"><label className="field-label" htmlFor="pt-job">อาชีพ</label><input id="pt-job" value={occupation} placeholder="ไม่บังคับ" onChange={(event) => setOccupation(event.target.value)} /></div>
        </div>
        <section className="case-graph-import">
          <div><strong>Import a Session knowledge graph</strong><p>Select a single-session <code>memo_hill_v1</code> JSON result. The graph is imported as provided; analysis metrics come from its node classes and typed relationships.</p></div>
          <input ref={fileRef} className="case-json-input" type="file" accept=".json,application/json" onChange={importGraph} />
          <button type="button" className="secondary-button" onClick={() => fileRef.current?.click()}><Icon name="upload" size={16} />{memoGraph ? "Replace JSON" : "Choose JSON"}</button>
          {importFileName && <div className={`case-import-status ${importError ? "error" : "success"}`}>
            <strong>{importFileName}</strong>
            {importError ? <span>{importError}</span> : memoGraph && <span>{memoGraph.nodes.filter((node) => node.class !== "Session" && node.class !== "Stage").length} graph nodes · {memoGraph.edges.length} relationships · transcript text not included</span>}
            {memoGraph && <button type="button" className="text-button" onClick={() => { setMemoGraph(undefined); setImportFileName(""); setImportError(""); }}>Remove file</button>}
          </div>}
        </section>
        {error && <p className="field-error">{error}</p>}
        <div className="modal-foot"><button type="button" className="secondary-button" onClick={onClose}>ยกเลิก</button><button type="submit" className="primary-button" disabled={saving}><Icon name="plus" size={17} />เพิ่ม</button></div>
      </form>
    </Modal>
  );
}
