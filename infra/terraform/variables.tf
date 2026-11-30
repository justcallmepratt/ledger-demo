variable "aws" {
  description = "false (default) targets LocalStack, free and offline. true targets a real AWS account with the credentials of the standard AWS environment or profile."
  type        = bool
  default     = false
}

variable "aws_region" {
  description = "Region for every resource."
  type        = string
  default     = "us-east-1"
}

variable "localstack_endpoint" {
  description = "Edge URL of LocalStack (or a compatible emulator). Only used when aws is false."
  type        = string
  default     = "http://localhost:4566"
}

variable "name_prefix" {
  description = "Prefix of every resource name."
  type        = string
  default     = "ledger-core"
}

variable "environment" {
  description = "Value of the environment tag."
  type        = string
  default     = "dev"
}

variable "bucket_name" {
  description = "Name of the reconciliation reports bucket. Null derives a globally unique name from the prefix and the account id."
  type        = string
  default     = null
}

variable "force_destroy" {
  description = "Allow terraform destroy to delete a non-empty bucket and a repository that still holds images. Keep false outside throwaway environments."
  type        = bool
  default     = false
}

variable "ecr_keep_images" {
  description = "How many images the ECR lifecycle policy keeps; older ones expire."
  type        = number
  default     = 10
}

variable "noncurrent_version_days" {
  description = "Days after which superseded versions of a report are deleted."
  type        = number
  default     = 90
}
