import os
from functools import lru_cache

import boto3
from botocore.config import Config
from botocore.exceptions import ClientError
from fastapi import HTTPException


@lru_cache
def client(public: bool):
    endpoint = os.getenv("S3_PUBLIC_ENDPOINT" if public else "S3_ENDPOINT")
    return boto3.client("s3", endpoint_url=endpoint, region_name=os.getenv("AWS_REGION", "us-east-1"),
                        config=Config(signature_version="s3v4", s3={"addressing_style": "path"}))


def location(file):
    return {"Bucket": os.environ["S3_BUCKET"], "Key": f"{file.org_id}/{file.id}"}


def upload_form(file):
    return client(True).generate_presigned_post(**location(file), ExpiresIn=300,
                                                Conditions=[["content-length-range", file.size, file.size]])


def uploaded_version(file):
    try:
        obj = client(False).head_object(**location(file))
    except ClientError as error:
        if error.response["ResponseMetadata"]["HTTPStatusCode"] == 404:
            raise HTTPException(409, "Upload has not arrived yet.") from error
        raise
    if obj["ContentLength"] != file.size:
        raise HTTPException(409, "Uploaded ciphertext size does not match.")
    version = obj.get("VersionId")
    if not version or version == "null":
        raise HTTPException(503, "Object storage requires bucket versioning.")
    return version


def download_url(file):
    return client(True).generate_presigned_url("get_object", ExpiresIn=60,
        Params={**location(file), "VersionId": file.object_version})


def purge_versions(file):
    s3 = client(False)
    obj = location(file)
    pages = s3.get_paginator("list_object_versions").paginate(Bucket=obj["Bucket"], Prefix=obj["Key"])
    for page in pages:
        for version in page.get("Versions", []) + page.get("DeleteMarkers", []):
            if version["Key"] == obj["Key"]:
                s3.delete_object(**obj, VersionId=version["VersionId"])
