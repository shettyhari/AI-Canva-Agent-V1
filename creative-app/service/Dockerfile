# Python service for PPTX export and image import.
# Build from the creative-app folder:  docker build -f service/Dockerfile -t acanva-python .
FROM python:3.12-slim

ENV PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1 HOST=0.0.0.0
WORKDIR /app

COPY service/requirements.txt service/requirements.txt
RUN pip install -r service/requirements.txt

COPY service/ service/
COPY lib/image_tools.py lib/image_tools.py
COPY export_pptx.py export_pptx.py

# PORT and PY_SERVICE_TOKEN are set by the hosting platform (see the README in service/)
CMD ["python", "service/server.py"]
