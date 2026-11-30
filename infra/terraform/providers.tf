locals {
  localstack = !var.aws
}

provider "aws" {
  region = var.aws_region

  # LocalStack mode: dummy credentials (the emulator accepts any), no account or metadata lookups,
  # path-style S3 addressing and every service on the single edge endpoint.
  access_key                  = local.localstack ? "test" : null
  secret_key                  = local.localstack ? "test" : null
  skip_credentials_validation = local.localstack
  skip_metadata_api_check     = local.localstack
  skip_requesting_account_id  = local.localstack
  s3_use_path_style           = local.localstack

  dynamic "endpoints" {
    for_each = local.localstack ? [var.localstack_endpoint] : []
    content {
      ecr = endpoints.value
      iam = endpoints.value
      s3  = endpoints.value
      sts = endpoints.value
    }
  }

  default_tags {
    tags = {
      project     = "ledger-core"
      environment = var.environment
      managed-by  = "terraform"
    }
  }
}
