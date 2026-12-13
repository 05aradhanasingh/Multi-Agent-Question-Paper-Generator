"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { API_BASE, isMissingProdApiUrl, sessionHeaders } from "@/lib/api";

type Section = {
  section_name: string;
  question_type: "MCQ" | "Short Answer" | "Long Answer" | "";
  count: string;
  marks_per_question: string;
  difficulty: "Easy" | "Medium" | "Hard" | "";
  blooms_level: string;
};

type GenerationResult = {
  job_id: string;
  question_paper_txt: string;
  answer_key_txt: string;
  agent_log: string[];
};

type ResultTab = "paper" | "key";

const EMPTY: Section = {
  section_name: "",
  question_type: "",
  count: "",
  marks_per_question: "",
  difficulty: "",
  blooms_level: "",
};

function filled(row: Section) {
  return Object.values(row).some((v) => String(v).trim() !== "");
}

function isPdfFile(file: File) {
  return (
    file.type === "application/pdf" ||
    file.name.toLowerCase().endsWith(".pdf")
  );
}

export default function Home() {
  const [subject, setSubject] = useState("");
  const [totalMarks, setTotalMarks] = useState("");
  const [timeAllowed, setTimeAllowed] = useState("");
  const [rows, setRows] = useState<Section[]>([{ ...EMPTY }]);
  const [queuedFiles, setQueuedFiles] = useState<File[]>([]);
  const [dragging, setDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [sessionFiles, setSessionFiles] = useState<string[]>([]);
  const [totalChunks, setTotalChunks] = useState(0);
  const [ingestMsg, setIngestMsg] = useState("");
  const [ingesting, setIngesting] = useState(false);
  const [ingested, setIngested] = useState(false);
  const [log, setLog] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<GenerationResult | null>(null);
  const [activeTab, setActiveTab] = useState<ResultTab>("paper");
  const [error, setError] = useState("");
  const [missingApiEnv, setMissingApiEnv] = useState(false);

  useEffect(() => {
    setMissingApiEnv(isMissingProdApiUrl());
    fetch(`${API_BASE}/api/session`, { headers: sessionHeaders() })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.ingested) {
          setIngested(true);
          setSessionFiles(data.files || []);
          setTotalChunks(data.chunks || 0);
        }
      })
      .catch(() => {});
  }, []);

  const computed = useMemo(() => {
    const used = rows.filter(filled);
    if (!used.length) return null;
    let sum = 0;
    for (const row of used) {
      const c = Number(row.count);
      const m = Number(row.marks_per_question);
      if (!c || !m) return null;
      sum += c * m;
    }
    return sum;
  }, [rows]);

  const errors = useMemo(() => {
    const list: string[] = [];
    if (!subject.trim()) list.push("Subject is required.");
    if (!totalMarks) list.push("Total marks is required.");
    if (!timeAllowed) list.push("Time allowed is required.");
    const used = rows.filter(filled);
    if (!used.length) list.push("Add at least one section.");
    used.forEach((row, i) => {
      if (
        !row.section_name ||
        !row.question_type ||
        !row.count ||
        !row.marks_per_question ||
        !row.difficulty ||
        !row.blooms_level
      ) {
        list.push(`Section ${i + 1} is incomplete.`);
      }
    });
    if (computed != null && totalMarks && computed !== Number(totalMarks)) {
      list.push(
        `Marks mismatch: sections add up to ${computed}, but total marks is ${totalMarks}.`
      );
    }
    return list;
  }, [subject, totalMarks, timeAllowed, rows, computed]);

  function addFiles(incoming: FileList | File[] | null) {
    if (!incoming) return;
    const list = Array.from(incoming);
    const valid = list.filter(isPdfFile);
    const rejected = list.filter((f) => !isPdfFile(f));
    if (rejected.length) {
      setError("Only PDF files are supported.");
    } else {
      setError("");
    }
    if (valid.length) {
      setQueuedFiles((prev) => {
        const existingNames = new Set(prev.map((f) => `${f.name}:${f.size}`));
        const next = [...prev];
        for (const f of valid) {
          const sig = `${f.name}:${f.size}`;
          if (!existingNames.has(sig)) {
            existingNames.add(sig);
            next.push(f);
          }
        }
        return next;
      });
      setIngestMsg("");
    }
  }

  function removeQueuedFile(index: number) {
    setQueuedFiles((prev) => prev.filter((_, i) => i !== index));
  }

  async function ingest() {
    if (ingesting || busy) return;
    if (!queuedFiles.length) {
      setError("Drop or upload at least one PDF file first.");
      return;
    }
    setError("");
    setIngesting(true);
    setIngestMsg("Ingesting uploaded PDFs...");
    try {
      const body = new FormData();
      queuedFiles.forEach((file) => body.append("files", file));
      const res = await fetch(`${API_BASE}/api/ingest`, {
        method: "POST",
        headers: sessionHeaders(),
        body,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setIngestMsg("");
        setError(data.detail || "Ingest failed.");
        return;
      }
      setIngested(true);
      setSessionFiles(data.session_files || []);
      setTotalChunks(data.total_chunks ?? data.chunks ?? 0);
      setIngestMsg(
        `Added ${data.files} file(s) (${data.pages} pages, ${data.chunks} chunks).`
      );
      setQueuedFiles([]);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    } catch (err) {
      setIngestMsg("");
      setError(
        err instanceof Error
          ? `Could not reach API (${API_BASE}): ${err.message}`
          : "Could not reach API."
      );
    } finally {
      setIngesting(false);
    }
  }

  async function clearSession() {
    if (ingesting || busy) return;
    setError("");
    try {
      const res = await fetch(`${API_BASE}/api/session`, {
        method: "DELETE",
        headers: sessionHeaders(),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.detail || "Failed to clear session.");
      }
      setIngested(false);
      setSessionFiles([]);
      setTotalChunks(0);
      setIngestMsg("Session vector store cleared.");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  function processSseChunk(chunk: string) {
    const dataLines = chunk
      .split(/\r?\n/)
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.replace(/^data:\s?/, ""));
    if (!dataLines.length) return;
    const raw = dataLines.join("\n").trim();
    if (!raw) return;
    const event = JSON.parse(raw);
    if (event.type === "progress") {
      setLog((prev) => [...prev, event.message]);
    } else if (event.type === "error") {
      throw new Error(event.message);
    } else if (event.type === "done") {
      setResult(event as GenerationResult);
      setActiveTab("paper");
      setLog(event.agent_log || []);
    }
  }

  async function generate() {
    if (errors.length || busy || ingesting || !ingested) return;
    setBusy(true);
    setError("");
    setResult(null);
    setLog(["Starting agents..."]);
    try {
      const res = await fetch(`${API_BASE}/api/generate`, {
        method: "POST",
        headers: sessionHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          subject_name: subject.trim(),
          total_marks: Number(totalMarks),
          time_allowed_mins: Number(timeAllowed),
          sections: rows.filter(filled).map((row) => ({
            section_name: row.section_name,
            question_type: row.question_type,
            count: Number(row.count),
            marks_per_question: Number(row.marks_per_question),
            difficulty: row.difficulty,
            blooms_level: row.blooms_level,
          })),
        }),
      });
      if (!res.ok || !res.body) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.detail || "Generation failed.");
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const chunks = buffer.split(/\r?\n\r?\n/);
        buffer = chunks.pop() || "";
        for (const chunk of chunks) {
          processSseChunk(chunk);
        }
      }
      if (buffer.trim()) {
        processSseChunk(buffer);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  function updateRow(index: number, patch: Partial<Section>) {
    setRows((prev) =>
      prev.map((row, i) => (i === index ? { ...row, ...patch } : row))
    );
  }

  function removeRow(index: number) {
    setRows((prev) =>
      prev.length > 1 ? prev.filter((_, i) => i !== index) : prev
    );
  }

  return (
    <main>
      <header className="hero">
        <h1>Multi-agent question paper generation system</h1>
        <p className="lede">
          Retrieve from your uploaded syllabus PDFs, draft questions, and export a text PDF.
        </p>
      </header>

      {missingApiEnv && (
        <div className="notice">
          <strong>Backend URL not configured:</strong> set{" "}
          <code>NEXT_PUBLIC_API_URL</code> in your Vercel Project Environment
          Variables to your deployed FastAPI server URL and redeploy.
        </div>
      )}

      <section className="card">
        <div className="card-header">
          <div className="card-icon" aria-hidden="true">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
              <polyline points="14 2 14 8 20 8" />
              <line x1="12" y1="18" x2="12" y2="12" />
              <polyline points="9 15 12 12 15 15" />
            </svg>
          </div>
          <div>
            <h2 className="card-title">Upload Study Material</h2>
            <p className="card-subtitle">
              Add syllabus PDFs to index or bundle more files into the current session
            </p>
          </div>
        </div>
        <div className="card-body">
          <input
            ref={fileInputRef}
            type="file"
            accept="application/pdf,.pdf"
            multiple
            hidden
            onChange={(e) => addFiles(e.target.files)}
          />

          <div
            className={dragging ? "dropbox dragging" : "dropbox"}
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              addFiles(e.dataTransfer.files);
            }}
          >
            <div className="dropbox-icon" aria-hidden="true">
              <svg width="68" height="52" viewBox="0 0 68 52" fill="none">
                <path
                  d="M52.5 22.2C51.2 12.6 43 5.2 33 5.2C24.9 5.2 18 10.1 15 17.1C8.3 18.1 3.2 23.9 3.2 30.8C3.2 38.4 9.4 44.6 17 44.6H51.2C57.6 44.6 62.8 39.4 62.8 33C62.8 27.1 58.3 22.6 52.5 22.2Z"
                  fill="#66A6FF"
                />
                <path
                  d="M44.5 7.5C47.5 10.2 49.4 14.1 49.4 18.4C49.4 19.8 49.2 21.1 48.8 22.4C41.8 22.1 36.2 16.4 36.2 9.4C36.2 7.9 36.5 6.4 37 5.1C39.8 5.2 42.3 6.1 44.5 7.5Z"
                  fill="#3B82F6"
                />
                <path
                  d="M33 21V36M33 21L26.5 27.5M33 21L39.5 27.5"
                  stroke="#FFFFFF"
                  strokeWidth="4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </div>
            <p className="dropbox-title">Drop file here</p>
            <p className="dropbox-or">OR</p>
            <button
              type="button"
              className="dropbox-btn"
              onClick={() => fileInputRef.current?.click()}
              disabled={busy || ingesting}
            >
              Upload File
            </button>
            <p className="dropbox-hint">
              Only PDF files are supported
            </p>
          </div>

          {queuedFiles.length > 0 && (
            <div className="file-chips">
              {queuedFiles.map((file, idx) => (
                <span className="file-chip" key={`${file.name}-${file.size}`}>
                  {file.name}
                  <button
                    type="button"
                    className="chip-remove"
                    onClick={() => removeQueuedFile(idx)}
                    aria-label={`Remove ${file.name}`}
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          )}

          <div className="actions">
            <button
              type="button"
              className="btn-primary"
              onClick={ingest}
              disabled={busy || ingesting || queuedFiles.length === 0}
            >
              {ingesting
                ? "Ingesting..."
                : ingested
                  ? "Add PDFs to session"
                  : "Ingest uploaded PDFs"}
            </button>
            <button
              type="button"
              className="btn-secondary"
              onClick={clearSession}
              disabled={busy || ingesting || !ingested}
            >
              Clear session index
            </button>
          </div>

          {ingestMsg && <div className="alert-ok">{ingestMsg}</div>}
          {ingested && sessionFiles.length > 0 && (
            <p className="muted">
              Session bundle: {sessionFiles.length} file(s) ({sessionFiles.join(", ")}),{" "}
              {totalChunks} chunk(s) indexed.
            </p>
          )}
        </div>
      </section>

      <section className="card">
        <div className="card-header">
          <div className="card-icon" aria-hidden="true">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <rect x="3" y="4" width="18" height="4" rx="1" />
              <path d="M5 8v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8" />
              <line x1="9" y1="12" x2="15" y2="12" />
            </svg>
          </div>
          <div>
            <h2 className="card-title">Paper Specification</h2>
            <p className="card-subtitle">
              Configure subject details, total marks, and exam sections
            </p>
          </div>
        </div>

        <div className="card-body">
          <div className="grid-2">
            <div className="field col-span-2">
              <label htmlFor="subject">Subject</label>
              <input
                id="subject"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="Fill your subject name (e.g. Software Engineering)"
              />
            </div>

            <div className="field">
              <label htmlFor="total-marks">Total Marks</label>
              <input
                id="total-marks"
                type="number"
                min={1}
                value={totalMarks}
                onChange={(e) => setTotalMarks(e.target.value)}
                placeholder="e.g. 50"
              />
            </div>

            <div className="field">
              <label htmlFor="time-allowed">Time Allowed (minutes)</label>
              <input
                id="time-allowed"
                type="number"
                min={1}
                value={timeAllowed}
                onChange={(e) => setTimeAllowed(e.target.value)}
                placeholder="e.g. 90"
              />
            </div>
          </div>

          {rows.map((row, i) => (
            <div className="section-card" key={i}>
              <div className="section-card-head">
                <span className="section-card-title">Section {i + 1}</span>
                {rows.length > 1 && (
                  <button
                    type="button"
                    className="btn-secondary btn-sm"
                    onClick={() => removeRow(i)}
                    disabled={busy}
                  >
                    Remove
                  </button>
                )}
              </div>

              <div className="grid-2">
                <div className="field">
                  <label>Section Name</label>
                  <input
                    value={row.section_name}
                    onChange={(e) =>
                      updateRow(i, { section_name: e.target.value })
                    }
                    placeholder="e.g. Section A"
                  />
                </div>

                <div className="field">
                  <label>Question Type</label>
                  <select
                    value={row.question_type}
                    onChange={(e) =>
                      updateRow(i, {
                        question_type: e.target.value as Section["question_type"],
                      })
                    }
                  >
                    <option value="">Select</option>
                    <option value="MCQ">MCQ</option>
                    <option value="Short Answer">Short Answer</option>
                    <option value="Long Answer">Long Answer</option>
                  </select>
                </div>

                <div className="field">
                  <label>Question Count</label>
                  <input
                    type="number"
                    min={1}
                    value={row.count}
                    onChange={(e) => updateRow(i, { count: e.target.value })}
                    placeholder="e.g. 5"
                  />
                </div>

                <div className="field">
                  <label>Marks Each</label>
                  <input
                    type="number"
                    min={1}
                    value={row.marks_per_question}
                    onChange={(e) =>
                      updateRow(i, { marks_per_question: e.target.value })
                    }
                    placeholder="e.g. 2"
                  />
                </div>

                <div className="field">
                  <label>Difficulty</label>
                  <select
                    value={row.difficulty}
                    onChange={(e) =>
                      updateRow(i, {
                        difficulty: e.target.value as Section["difficulty"],
                      })
                    }
                  >
                    <option value="">Select</option>
                    <option value="Easy">Easy</option>
                    <option value="Medium">Medium</option>
                    <option value="Hard">Hard</option>
                  </select>
                </div>

                <div className="field">
                  <label>Bloom&apos;s Level</label>
                  <select
                    value={row.blooms_level}
                    onChange={(e) =>
                      updateRow(i, { blooms_level: e.target.value })
                    }
                  >
                    <option value="">Select</option>
                    <option value="Remember">Remember</option>
                    <option value="Understand">Understand</option>
                    <option value="Apply">Apply</option>
                    <option value="Analyze">Analyze</option>
                    <option value="Evaluate">Evaluate</option>
                    <option value="Create">Create</option>
                  </select>
                </div>
              </div>
            </div>
          ))}

          {computed != null && (
            <p className="muted">Sum of section marks: {computed}</p>
          )}

          {errors.map((msg) => (
            <div className="alert-error" key={msg}>
              {msg}
            </div>
          ))}
          {!ingested && (
            <div className="alert-error">
              Upload and ingest at least one PDF before generating.
            </div>
          )}
          {error && <div className="alert-error">{error}</div>}

          <div className="actions">
            <button
              type="button"
              className="btn-secondary"
              onClick={() => setRows((prev) => [...prev, { ...EMPTY }])}
              disabled={busy}
            >
              Add section
            </button>
            <button
              type="button"
              className="btn-primary"
              onClick={generate}
              disabled={busy || ingesting || errors.length > 0 || !ingested}
            >
              {busy ? "Generating..." : "Generate paper"}
            </button>
          </div>
        </div>
      </section>

      {log.length > 0 && (
        <section className="card">
          <div className="card-header">
            <div className="card-icon" aria-hidden="true">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
              </svg>
            </div>
            <div>
              <h2 className="card-title">Agent Progress</h2>
              <p className="card-subtitle">Live status from the multi-agent pipeline</p>
            </div>
          </div>
          <div className="card-body">
            <div className="agent-log">
              {log.map((item, i) => (
                <div
                  key={i}
                  className={
                    i === log.length - 1 && busy
                      ? "agent-step current"
                      : "agent-step done"
                  }
                >
                  {item}
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {result && (
        <section className="card">
          <div className="card-header">
            <div className="card-icon" aria-hidden="true">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                <polyline points="7 10 12 15 17 10" />
                <line x1="12" y1="15" x2="12" y2="3" />
              </svg>
            </div>
            <div>
              <h2 className="card-title">Generated Paper & Answer Key</h2>
              <p className="card-subtitle">Download formatted PDFs or plain text files</p>
            </div>
          </div>
          <div className="card-body">
            <div className="downloads">
              <a
                className="btn-primary"
                href={`${API_BASE}/api/download/${result.job_id}/question.pdf`}
                target="_blank"
                rel="noreferrer"
              >
                Question paper PDF
              </a>
              <a
                className="btn-secondary"
                href={`${API_BASE}/api/download/${result.job_id}/question.txt`}
                target="_blank"
                rel="noreferrer"
              >
                Question paper TXT
              </a>
              <a
                className="btn-secondary"
                href={`${API_BASE}/api/download/${result.job_id}/answer.pdf`}
                target="_blank"
                rel="noreferrer"
              >
                Answer key PDF
              </a>
              <a
                className="btn-secondary"
                href={`${API_BASE}/api/download/${result.job_id}/answer.txt`}
                target="_blank"
                rel="noreferrer"
              >
                Answer key TXT
              </a>
            </div>

            <div className="tabs">
              <button
                type="button"
                className={activeTab === "paper" ? "tab active" : "tab"}
                onClick={() => setActiveTab("paper")}
              >
                Question paper
              </button>
              <button
                type="button"
                className={activeTab === "key" ? "tab active" : "tab"}
                onClick={() => setActiveTab("key")}
              >
                Answer key
              </button>
            </div>

            {activeTab === "paper" && <pre>{result.question_paper_txt}</pre>}
            {activeTab === "key" && <pre>{result.answer_key_txt}</pre>}
          </div>
        </section>
      )}
    </main>
  );
}
