import os
from typing import Any

import httpx

GNANI_STT_URL = os.getenv(
    "GNANI_STT_URL", "https://asr.gnani.ai/v1/speech-to-text"
)
GNANI_TTS_URL = os.getenv(
    "GNANI_TTS_URL", "https://tts.gnani.ai/v1/text-to-speech"
)


async def transcribe_bystander_audio(
    audio_bytes: bytes,
    language: str = "hi-IN",
    filename: str = "bystander.webm",
) -> dict[str, Any]:
    """Transcribe bystander audio using Gnani.ai with browser speech fallback flag."""
    api_key = os.getenv("GNANI_API_KEY")
    if not api_key or not audio_bytes:
        return {
            "transcript": "",
            "provider": "browser-speech-fallback",
            "fallback_to_browser_speech": True,
        }

    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            res = await client.post(
                GNANI_STT_URL,
                headers={"Authorization": f"Bearer {api_key}"},
                data={"language": language},
                files={"audio": (filename, audio_bytes, "audio/webm")},
            )
            res.raise_for_status()
            payload = res.json()
            transcript = (
                payload.get("transcript")
                or payload.get("text")
                or ""
            )
            if transcript:
                return {
                    "transcript": transcript,
                    "provider": "gnani.ai",
                    "fallback_to_browser_speech": False,
                }
    except Exception:
        pass

    return {
        "transcript": "",
        "provider": "browser-speech-fallback",
        "fallback_to_browser_speech": True,
    }


async def synthesize_voice_prompt(
    text: str,
    language: str = "hi-IN",
) -> dict[str, Any]:
    """Synthesize speakerphone prompt via Gnani.ai with browser speechSynthesis fallback."""
    api_key = os.getenv("GNANI_API_KEY")
    if not api_key:
        return {
            "audio_base64": None,
            "text": text,
            "language": language,
            "fallback_to_browser_speech": True,
        }

    try:
        async with httpx.AsyncClient(timeout=4.0) as client:
            res = await client.post(
                GNANI_TTS_URL,
                headers={
                    "Authorization": f"Bearer {api_key}",
                    "Content-Type": "application/json",
                },
                json={"text": text, "language": language},
            )
            res.raise_for_status()
            payload = res.json()
            audio_b64 = payload.get("audio") or payload.get("audio_base64")
            if audio_b64:
                return {
                    "audio_base64": audio_b64,
                    "text": text,
                    "language": language,
                    "fallback_to_browser_speech": False,
                }
    except Exception:
        pass

    return {
        "audio_base64": None,
        "text": text,
        "language": language,
        "fallback_to_browser_speech": True,
    }
