from __future__ import annotations

from typing import Literal

from pydantic import BaseModel

QuestionKind = Literal["MCQ", "Short", "Long"]
Difficulty = Literal["Easy", "Medium", "Hard"]


class PaperMetadata(BaseModel):
    title: str
    total_marks: int
    time_allowed_mins: int


class Question(BaseModel):
    id: str
    section: str
    type: QuestionKind
    topic: str
    question_text: str
    options: list[str] | None = None
    correct_answer: str
    step_by_step_solution: str
    marks: int
    difficulty: Difficulty
    blooms_level: str
    source_excerpt: str | None = None
    retrieval_score: float | None = None


class QuestionPaper(BaseModel):
    paper_metadata: PaperMetadata
    questions: list[Question]
