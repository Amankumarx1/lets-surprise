"""Vercel Serverless Python entrypoint exposing the FastAPI application."""

from backend.main import app

__all__ = ["app"]
