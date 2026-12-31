from __future__ import annotations

import base64
import re
from typing import Literal, Optional

from pydantic import BaseModel, Field, field_validator

_HEX_RE = re.compile(r"^#[0-9a-fA-F]{6}$")

FontFamily = Literal["serif", "script", "sans", "handwriting", "playful", "mono"]
BorderStyle = Literal["clean", "dashed", "double", "glow", "corners"]
PaperPattern = Literal["solid", "dots", "stripes", "sparkles", "grid"]
StickerPos = Literal["top-right", "beside", "corners", "top-center"]
RevealEffect = Literal["confetti", "gold_rain", "fireworks", "hearts", "neon"]
AvatarStyle = Literal[
    "3d-arjun",
    "3d-mia",
    "3d-kabir",
    "3d-zoya",
    "3d-tara",
    "3d-mia-teal",
    "3d-tara-emerald",
    "3d-tara-plum",
    "adventurer",
    "jonna-kids",
    "avataaars",
    "big-smile",
    "big-ears",
    "toon-head",
    "micah",
    "open-peeps",
    "miniavs",
    "pixel-art",
    "bottts",
]
_AVATAR_SEED_RE = re.compile(r"[^A-Za-z0-9 _-]+")


def _clean_text(value: str, max_len: int) -> str:
    cleaned = " ".join(value.strip().split())
    if len(cleaned) > max_len:
        raise ValueError(f"Must be at most {max_len} characters.")
    return cleaned


class StickerItem(BaseModel):
    emoji: str = Field(..., min_length=1, max_length=12)
    x: float = Field(default=82.0, ge=5.0, le=95.0)
    y: float = Field(default=22.0, ge=8.0, le=92.0)
    scale: float = Field(default=1.0, ge=0.6, le=1.8)
    rot: float = Field(default=0.0, ge=-45.0, le=45.0)

    @field_validator("emoji")
    @classmethod
    def validate_emoji(cls, v: str) -> str:
        cleaned = v.strip()
        if not cleaned or len(cleaned) > 12:
            raise ValueError("Sticker must be a short emoji or symbol.")
        return cleaned


class ChitStyle(BaseModel):
    bg_color: str = Field(default="#FFF8EA")
    bg_color_2: Optional[str] = Field(default=None)
    text_color: str = Field(default="#2C1015")
    accent_color: str = Field(default="#D99622")
    seal_color: str = Field(default="#F5B63B")
    font_family: FontFamily = Field(default="serif")
    border_style: BorderStyle = Field(default="double")
    pattern: PaperPattern = Field(default="sparkles")
    sticker: str = Field(default="✨", max_length=12)
    sticker_pos: StickerPos = Field(default="top-right")
    stickers: list[StickerItem] = Field(default_factory=list, max_length=6)
    reveal_effect: RevealEffect = Field(default="confetti")
    foil_shimmer: bool = Field(default=True)
    avatar_style: AvatarStyle = Field(default="3d-arjun")
    avatar_seed: str = Field(default="", max_length=40)
    tagline: str = Field(default="", max_length=36)
    tilt: float = Field(default=0.0, ge=-8.0, le=8.0)
    name_scale: float = Field(default=1.0, ge=0.8, le=1.25)
    doodle_data: Optional[str] = Field(default=None, max_length=65000)

    @field_validator("bg_color", "text_color", "accent_color", "seal_color")
    @classmethod
    def validate_hex(cls, v: str) -> str:
        val = v.strip()
        if not _HEX_RE.match(val):
            raise ValueError("Colors must be valid 6-digit hex values like #FFD166.")
        return val.upper()

    @field_validator("bg_color_2")
    @classmethod
    def validate_hex_optional(cls, v: Optional[str]) -> Optional[str]:
        if v is None or not v.strip():
            return None
        val = v.strip()
        if not _HEX_RE.match(val):
            raise ValueError("Secondary gradient color must be a valid 6-digit hex value.")
        return val.upper()

    @field_validator("sticker")
    @classmethod
    def validate_sticker(cls, v: str) -> str:
        cleaned = v.strip()
        if len(cleaned) > 12:
            raise ValueError("Sticker must be a short emoji or symbol.")
        return cleaned

    @field_validator("tagline")
    @classmethod
    def validate_tagline(cls, v: str) -> str:
        return _clean_text(v, 36)

    @field_validator("avatar_seed")
    @classmethod
    def validate_avatar_seed(cls, v: str) -> str:
        cleaned = _AVATAR_SEED_RE.sub("", str(v or "")).strip()
        return cleaned[:40]

    @field_validator("doodle_data")
    @classmethod
    def validate_doodle(cls, v: Optional[str]) -> Optional[str]:
        if v is None or not v.strip():
            return None
        val = v.strip()
        prefix = "data:image/png;base64,"
        if not val.startswith(prefix):
            raise ValueError("Doodle must be a valid PNG image.")
        raw_b64 = val[len(prefix):]
        try:
            decoded = base64.b64decode(raw_b64, validate=True)
        except Exception as exc:
            raise ValueError("Doodle image encoding is invalid.") from exc
        if len(decoded) > 46000 or not decoded.startswith(b"\x89PNG\r\n\x1a\n"):
            raise ValueError("Doodle must be a valid PNG under 45 KB.")
        return val


class CreateRoomRequest(BaseModel):
    room_name: str = Field(..., min_length=1, max_length=60)
    host_name: str = Field(..., min_length=1, max_length=36)
    target_count: int = Field(default=8, ge=2, le=100)
    host_participates: bool = Field(default=True)
    host_chit_style: Optional[ChitStyle] = Field(default=None)

    @field_validator("room_name")
    @classmethod
    def validate_room_name(cls, v: str) -> str:
        cleaned = _clean_text(v, 60)
        if not cleaned:
            raise ValueError("Circle name is required.")
        return cleaned

    @field_validator("host_name")
    @classmethod
    def validate_host_name(cls, v: str) -> str:
        cleaned = _clean_text(v, 36)
        if not cleaned:
            raise ValueError("Your display name is required.")
        return cleaned


class JoinRoomRequest(BaseModel):
    display_name: str = Field(..., min_length=1, max_length=36)
    chit_style: Optional[ChitStyle] = Field(default=None)

    @field_validator("display_name")
    @classmethod
    def validate_display_name(cls, v: str) -> str:
        cleaned = _clean_text(v, 36)
        if not cleaned:
            raise ValueError("Display name is required.")
        return cleaned


class UpdateMyChitRequest(BaseModel):
    chit_style: ChitStyle


class ReadyRequest(BaseModel):
    is_ready: bool


class GuessRequest(BaseModel):
    guessed_participant_id: str = Field(..., min_length=1, max_length=64)


class SecretNoteRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=280)

    @field_validator("message")
    @classmethod
    def validate_message(cls, v: str) -> str:
        # Preserve intentional line breaks (collapsed to at most 2) while trimming junk whitespace.
        lines = [" ".join(line.split()) for line in str(v).replace("\r\n", "\n").replace("\r", "\n").split("\n")]
        cleaned = "\n".join(lines).strip()
        while "\n\n\n" in cleaned:
            cleaned = cleaned.replace("\n\n\n", "\n\n")
        if not cleaned:
            raise ValueError("Write a short message before sealing your note.")
        if len(cleaned) > 280:
            raise ValueError("Secret note must be at most 280 characters.")
        return cleaned


class ShareNoteRequest(BaseModel):
    shared: bool = Field(default=True)


class ChatMessageRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=240)

    @field_validator("message")
    @classmethod
    def validate_chat_message(cls, v: str) -> str:
        cleaned = " ".join(str(v).replace("\r\n", " ").replace("\n", " ").split()).strip()
        if not cleaned:
            raise ValueError("Type a message before sending.")
        if len(cleaned) > 240:
            raise ValueError("Chat messages must be at most 240 characters.")
        return cleaned


class ChatMessageResponse(BaseModel):
    id: int
    participant_id: Optional[str] = None
    display_name: str
    avatar_color: str
    avatar_style: Optional[str] = None
    avatar_seed: Optional[str] = None
    is_host: bool = False
    message: str
    created_at: str


class RecoverSessionRequest(BaseModel):
    display_name: str = Field(..., min_length=1, max_length=36)
    recovery_pin: str = Field(..., min_length=4, max_length=6)

    @field_validator("display_name")
    @classmethod
    def validate_display_name(cls, v: str) -> str:
        cleaned = _clean_text(v, 36)
        if not cleaned:
            raise ValueError("Display name is required.")
        return cleaned

    @field_validator("recovery_pin")
    @classmethod
    def validate_pin(cls, v: str) -> str:
        cleaned = v.strip()
        if not cleaned.isdigit() or len(cleaned) != 4:
            raise ValueError("Recovery PIN must be 4 digits.")
        return cleaned


class ExclusionPairRequest(BaseModel):
    participant_a: str = Field(..., min_length=1, max_length=64)
    participant_b: str = Field(..., min_length=1, max_length=64)


class ExclusionPairResponse(BaseModel):
    id_a: str
    name_a: str
    id_b: str
    name_b: str


class UpdateRoomRequest(BaseModel):
    room_name: Optional[str] = Field(default=None, min_length=1, max_length=60)
    target_count: Optional[int] = Field(default=None, ge=2, le=100)

    @field_validator("room_name")
    @classmethod
    def validate_room_name(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        cleaned = _clean_text(v, 60)
        if not cleaned:
            raise ValueError("Circle name cannot be blank.")
        return cleaned


RoomStatus = Literal["lobby", "drawn", "completed"]


class PublicParticipant(BaseModel):
    id: str
    display_name: str
    avatar_color: str
    is_host: bool
    is_ready: bool = False
    joined_at: str
    chit_style: Optional[ChitStyle] = None


class ActivityEvent(BaseModel):
    id: int
    event_type: str
    display_name: Optional[str] = None
    avatar_color: Optional[str] = None
    message: str
    created_at: str


class SessionMe(BaseModel):
    role: Literal["host", "participant"]
    is_host: bool
    is_participant: bool
    is_ready: bool = False
    participant_id: Optional[str] = None
    display_name: str
    avatar_color: str
    my_guess_id: Optional[str] = None
    chit_style: Optional[ChitStyle] = None


class RoomPreviewResponse(BaseModel):
    code: str
    name: str
    status: RoomStatus
    round_number: int = 1
    participant_count: int
    ready_count: int = 0
    guesses_count: int = 0
    notes_count: int = 0
    shared_notes_count: int = 0
    chat_count: int = 0
    target_count: int
    revealed_count: int
    can_join: bool
    finale_revealed: bool = False
    created_at: str
    locked_at: Optional[str] = None
    drawn_at: Optional[str] = None
    completed_at: Optional[str] = None
    finale_revealed_at: Optional[str] = None
    authenticated: bool = False
    me: Optional[SessionMe] = None
    participants: Optional[list[PublicParticipant]] = None
    exclusions: Optional[list[ExclusionPairResponse]] = None
    activity: Optional[list[ActivityEvent]] = None


class AuthSessionPayload(BaseModel):
    token: str
    role: Literal["host", "participant"]
    is_host: bool
    is_participant: bool
    participant_id: Optional[str] = None
    display_name: str
    avatar_color: str
    recovery_pin: Optional[str] = None


class CreateOrJoinResponse(BaseModel):
    room: RoomPreviewResponse
    session: AuthSessionPayload


class RecipientInfo(BaseModel):
    id: str
    display_name: str
    avatar_color: str
    chit_style: Optional[ChitStyle] = None


class AssignmentResponse(BaseModel):
    status: RoomStatus
    round_number: int = 1
    has_assignment: bool
    has_revealed: bool
    revealed_at: Optional[str] = None
    recipient: Optional[RecipientInfo] = None
    revealed_count: int
    guesses_count: int = 0
    notes_count: int = 0
    my_guess_id: Optional[str] = None
    my_note: Optional[str] = None
    my_note_sent_at: Optional[str] = None
    has_received_note: bool = False
    received_note: Optional[str] = None
    received_note_sent_at: Optional[str] = None
    received_note_shared: bool = False
    received_note_from_name: Optional[str] = None
    received_note_from_avatar_style: Optional[str] = None
    received_note_from_avatar_seed: Optional[str] = None
    total_participants: int
    finale_revealed: bool = False


class FinaleParticipantRef(BaseModel):
    id: str
    display_name: str
    avatar_color: str
    avatar_style: Optional[str] = None
    avatar_seed: Optional[str] = None


class FinaleGuessResult(BaseModel):
    participant_id: str
    display_name: str
    guessed_giver_id: Optional[str] = None
    guessed_giver_name: Optional[str] = None
    actual_giver_id: str
    actual_giver_name: str
    guessed_correctly: bool = False


class FinalePairing(BaseModel):
    giver: FinaleParticipantRef
    receiver: FinaleParticipantRef


class FinaleNoteEntry(BaseModel):
    receiver_id: str
    receiver_name: str
    receiver_avatar_style: Optional[str] = None
    receiver_avatar_seed: Optional[str] = None
    giver_id: str
    giver_name: str
    giver_avatar_style: Optional[str] = None
    giver_avatar_seed: Optional[str] = None
    has_note: bool = False
    shared: bool = False
    shared_at: Optional[str] = None
    message: Optional[str] = None


class FinaleResponse(BaseModel):
    code: str
    round_number: int = 1
    revealed_at: str
    pairings: list[FinalePairing]
    guesses: list[FinaleGuessResult] = Field(default_factory=list)
    winners: list[str] = Field(default_factory=list)
    notes: list[FinaleNoteEntry] = Field(default_factory=list)
    notes_count: int = 0
    shared_notes_count: int = 0
