"""Split long text into parts that a speech model can handle one at a time.

Parts break at paragraph and sentence ends where possible, so the joins land
where a speaker would pause anyway. Works for English, Tamil, Hindi and Sinhala
punctuation (including the Devanagari danda).
"""

from __future__ import annotations

import re
from dataclasses import dataclass

MAX_PART_CHARS = 500

_SENTENCE_END = re.compile(r"(?<=[.!?…।॥])[\"'”’)\]]*\s+")
_CLAUSE_END = re.compile(r"(?<=[,;:،])\s+")


@dataclass(frozen=True)
class Part:
    text: str
    paragraph_end: bool  # a longer pause follows


def _pieces(text: str, pattern: re.Pattern) -> list[str]:
    return [p.strip() for p in pattern.split(text) if p.strip()]


def _hard_split(text: str, limit: int) -> list[str]:
    out: list[str] = []
    while len(text) > limit:
        cut = text.rfind(" ", 0, limit + 1)
        if cut <= 0:
            cut = limit  # one very long word: cut it
        out.append(text[:cut].strip())
        text = text[cut:].strip()
    if text:
        out.append(text)
    return out


def _units(sentence: str, limit: int) -> list[str]:
    if len(sentence) <= limit:
        return [sentence]
    units: list[str] = []
    for clause in _pieces(sentence, _CLAUSE_END):
        units.extend(_hard_split(clause, limit))
    return units


def _pack(units: list[str], limit: int) -> list[str]:
    parts: list[str] = []
    current = ""
    for unit in units:
        if current and len(current) + 1 + len(unit) > limit:
            parts.append(current)
            current = unit
        else:
            current = f"{current} {unit}" if current else unit
    if current:
        parts.append(current)
    return parts


def split_text(text: str, limit: int = MAX_PART_CHARS) -> list[Part]:
    paragraphs = [re.sub(r"\s+", " ", p).strip() for p in re.split(r"\n\s*\n", text)]
    parts: list[Part] = []
    for paragraph in filter(None, paragraphs):
        units = [u for s in _pieces(paragraph, _SENTENCE_END) for u in _units(s, limit)]
        packed = _pack(units, limit)
        parts.extend(Part(p, i == len(packed) - 1) for i, p in enumerate(packed))
    return parts
