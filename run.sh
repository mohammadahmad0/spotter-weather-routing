#!/usr/bin/env bash
# Run the Weather-Aware Truck Routing app locally.
# Assumes: python venv at ./venv, frontend already built (npm run build).
set -e
cd "$(dirname "$0")"

if [ ! -d "venv" ]; then
  python3 -m venv venv
  ./venv/bin/pip install -r requirements.txt
fi

if [ ! -f "frontend/dist/index.html" ]; then
  echo "Building the React frontend…"
  (cd frontend && npm install && npm run build)
fi

cd backend
../venv/bin/python manage.py migrate --run-syncdb
echo "Starting at http://127.0.0.1:8000"
../venv/bin/python manage.py runserver 127.0.0.1:8000
