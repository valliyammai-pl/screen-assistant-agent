"""FastAPI backend for the Screen Assistant Agent."""

from __future__ import annotations

import base64
import binascii
import os
from pathlib import Path
from typing import Optional

from dotenv import load_dotenv
from fastapi import FastAPI, Header, HTTPException
from fastapi.staticfiles import StaticFiles
from google import genai
from google.genai import types
from pydantic import BaseModel, Field

load_dotenv()

BASE_DIR = Path(__file__).resolve().parent
WEB_DIR = BASE_DIR / "web"
MODEL_NAME = "gemini-3.5-flash-lite"

app = FastAPI(title="Screen Assistant Agent", version="0.1.0")


class AnalyzeRequest(BaseModel):
    """Payload for screenshot analysis."""

    image: str = Field(..., description="Base64-encoded image or data URL.")
    prompt: str = Field(
        default="Analyze this screenshot and assist with what is visible.",
        description="Instruction or question about the screenshot.",
    )
    mime_type: str = Field(
        default="image/png",
        description="MIME type used when image is raw base64 without a data URL prefix.",
    )


class AnalyzeResponse(BaseModel):
    """Response returned by /api/analyze."""

    answer: str
    model: str


def _resolve_api_key(x_api_key: Optional[str]) -> str:
    """Resolve Gemini API key from request header or environment."""
    candidate = (x_api_key or "").strip() or os.getenv("GEMINI_API_KEY", "").strip()
    if not candidate or candidate == "your_api_key_here":
        raise HTTPException(
            status_code=401,
            detail="Missing Gemini API key. Set GEMINI_API_KEY in .env or send an X-API-Key header.",
        )
    return candidate


def _decode_base64_image(raw_image: str, default_mime: str) -> tuple[bytes, str]:
    """Decode raw base64 or a data URL into raw bytes and a MIME type."""
    payload = raw_image.strip()
    mime_type = default_mime or "image/png"

    if payload.startswith("data:") and "," in payload:
        header, payload = payload.split(",", 1)
        # Example: data:image/png;base64
        meta = header[5:].split(";")[0].strip()
        if meta:
            mime_type = meta

    if not payload:
        raise HTTPException(status_code=400, detail="Image payload is empty.")

    try:
        image_bytes = base64.b64decode(payload, validate=True)
    except (binascii.Error, ValueError) as exc:
        raise HTTPException(status_code=400, detail=f"Invalid base64 image data: {exc}") from exc

    if not image_bytes:
        raise HTTPException(status_code=400, detail="Decoded image is empty.")

    return image_bytes, mime_type


@app.get("/api/health")
async def health() -> dict[str, str]:
    """Simple health check endpoint."""
    return {"status": "ok", "model": MODEL_NAME}


@app.post("/api/analyze", response_model=AnalyzeResponse)
async def analyze_screen(
    request: AnalyzeRequest,
    x_api_key: Optional[str] = Header(default=None, alias="X-API-Key"),
) -> AnalyzeResponse:
    """Analyze a base64-encoded screenshot with Gemini 2.5 Flash."""
    api_key = _resolve_api_key(x_api_key)
    image_bytes, mime_type = _decode_base64_image(request.image, request.mime_type)
    prompt = request.prompt.strip() or "Analyze this screenshot and assist with what is visible."

    try:
        client = genai.Client(api_key=api_key)
        response = client.models.generate_content(
            model=MODEL_NAME,
            contents=[
                types.Part.from_bytes(data=image_bytes, mime_type=mime_type),
                prompt,
            ],
        )
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Gemini API request failed: {exc}") from exc

    answer = (response.text or "").strip()
    if not answer:
        answer = "No response text was returned by the model."

    return AnalyzeResponse(answer=answer, model=MODEL_NAME)


WEB_DIR.mkdir(parents=True, exist_ok=True)
app.mount("/", StaticFiles(directory=str(WEB_DIR), html=True), name="web")


if __name__ == "__main__":
    import uvicorn

    port = int(os.getenv("PORT", "8000"))
    uvicorn.run("server:app", host="127.0.0.1", port=port, reload=False)
