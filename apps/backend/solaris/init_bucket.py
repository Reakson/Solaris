"""Initialize the private bucket for the local Compose stack."""
import os
import time

from botocore.exceptions import ClientError, EndpointConnectionError
from .storage import client


def initialize():
    s3 = client(False)
    bucket = os.environ["S3_BUCKET"]
    for attempt in range(30):
        try:
            s3.head_bucket(Bucket=bucket)
            break
        except EndpointConnectionError:
            if attempt == 29:
                raise
            time.sleep(1)
        except ClientError as error:
            status = error.response["ResponseMetadata"]["HTTPStatusCode"]
            if status == 404:
                s3.create_bucket(Bucket=bucket)
                break
            if status < 500 or attempt == 29:
                raise
            time.sleep(1)
    s3.put_bucket_versioning(Bucket=bucket, VersioningConfiguration={"Status": "Enabled"})


if __name__ == "__main__":
    initialize()
