FROM python:3.12-slim

WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY backend ./backend
COPY frontend ./frontend
COPY supabase ./supabase
COPY run.py .

ENV NEW_YEAR_CHIT_HOST=0.0.0.0
ENV NEW_YEAR_CHIT_PORT=8000
ENV NEW_YEAR_CHIT_DATA_DIR=/app/data

EXPOSE 8000

CMD ["sh", "-c", "uvicorn backend.main:app --host 0.0.0.0 --port ${PORT:-8000}"]
