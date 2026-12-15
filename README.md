# Multi-Agent Question Paper Generation System

An AI-powered exam authoring application built with **Next.js** (Vercel) and **FastAPI + CrewAI + ChromaDB** (Python backend). It ingests your uploaded syllabus PDFs into a session-isolated vector store and uses specialized agents to generate syllabus-grounded question papers and step-by-step answer keys as printable PDF and TXT files.

## Functionalities

- **PDF-Only Syllabus Upload & Drag-and-Drop:** Upload one or multiple PDF files via the dropbox or file picker.
- **Session-Scoped RAG Bundling:** Uploaded PDFs are indexed under your browser's `X-Session-Id`. You can upload additional PDFs later to bundle them with previously uploaded files in the same session, re-upload a file to update its chunks, or clear the session index anytime.
- **Customizable Exam Specification:** Configure Subject, Total Marks, Time Allowed, and any number of sections with:
  - Question Type (`MCQ`, `Short Answer`, `Long Answer`)
  - Question Count & Marks Each (automatically checked against Total Marks)
  - Difficulty (`Easy`, `Medium`, `Hard`)
  - Bloom's Taxonomy Level (`Remember`, `Understand`, `Apply`, `Analyze`, `Evaluate`, `Create`)
- **Live Agent Progress:** Streams real-time pipeline status updates via Server-Sent Events (SSE).
- **Preview & Export:** View both the **Question paper** and **Answer key** directly in the browser, and download formatted **PDF** and **TXT** files for each.

## How It Works

1. **Ingestion (`POST /api/ingest`)**
   - Uploaded PDFs are parsed with `pypdf`, chunked (3,200 characters with 600-character overlap), embedded, and stored in a session-isolated ChromaDB collection (`data/chroma/<session_id>`).
   - Adding more PDFs in the same session appends to the existing collection (replacing only chunks from matching filenames).

2. **Multi-Agent Generation (`POST /api/generate`)**
   - **Curriculum & Retrieval Specialist:** Searches the session's ChromaDB collection (`search_syllabus`) and combines retrieved chunks for every configured section into a grounded syllabus context.
   - **Question Paper Author:** Drafts all questions, MCQ options, correct answers, and step-by-step solutions matching the exact paper spec and retrieved context.
   - **Formatting & Layout Agent:** Converts the generated paper into exam-style A4 PDFs (`fpdf2`) and plain text files.

3. **Streaming & Downloads (`GET /api/download/{job_id}/{kind}`)**
   - Progress events stream to the frontend over SSE, followed by the final question paper, answer key, and download links for `question.pdf`, `question.txt`, `answer.pdf`, and `answer.txt`.

## How to Use the Deployed Web App

1. **Upload Study Material**
   - Drag and drop one or more PDF files into the dropbox (or click **Upload File**). *Only PDF files are supported.*
   - Click **Ingest uploaded PDFs** to index them into your session.
   - *(Optional)* To include additional chapters or notes in the same paper, drop more PDFs and click **Add PDFs to session**. Click **Clear session index** to start fresh.

2. **Configure Paper Specification**
   - Enter the **Subject**, **Total Marks**, and **Time Allowed (minutes)**.
   - Fill out **Section 1** (Section Name, Question Type, Question Count, Marks Each, Difficulty, and Bloom's Level).
   - Click **Add section** if you want multiple sections. Make sure the sum of `Question Count × Marks Each` across all sections equals **Total Marks**.

3. **Generate & Download**
   - Click **Generate paper** and watch the **Agent Progress** card as each agent completes its step.
   - Once finished, switch between the **Question paper** and **Answer key** tabs to preview the output, or use the buttons to download the **PDF** and **TXT** files.

