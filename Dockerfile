# Weather-Aware Truck Routing — single-service Docker image.
# Build: docker build -t spotter-weather-routing .
# Run:   docker run -e DJANGO_SECRET_KEY='<random>' -e ALLOWED_HOSTS='<your-host>' -p 8000:8000 spotter-weather-routing
# Listens on $PORT (default 8000); Hugging Face Spaces sets PORT=7860.
FROM python:3.12-slim

# Node 20 (Vite 8 requires Node 20.19+)
RUN apt-get update && apt-get install -y --no-install-recommends curl ca-certificates \
    && curl -fsSL https://deb.nodesource.com/setup_20.x | bash - \
    && apt-get install -y --no-install-recommends nodejs \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY frontend/ frontend/
RUN cd frontend && npm install && npm run build && cd ..
COPY backend/ backend/
WORKDIR /app/backend
RUN python manage.py migrate --run-syncdb \
    && python manage.py collectstatic --noinput \
    && chmod -R a+rwX /app/backend

ENV DJANGO_DEBUG=False
EXPOSE 8000
CMD ["sh", "-c", "gunicorn truckroute.wsgi:application --bind 0.0.0.0:${PORT:-8000}"]
