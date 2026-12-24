FROM python:3.13-alpine
COPY helper.py /helper.py
# Where synced data is kept, writable whichever user runs it.
RUN install -d -m 1777 /data
CMD ["python", "-u", "/helper.py"]
