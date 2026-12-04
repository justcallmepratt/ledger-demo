output "ecr_repository_url" {
  description = "Where to push the image: docker tag and push <url>:<tag>."
  value       = aws_ecr_repository.ledger_service.repository_url
}

output "reports_bucket" {
  description = "Name of the reconciliation reports bucket."
  value       = aws_s3_bucket.reports.bucket
}

output "ledger_service_role_arn" {
  description = "Role the ledger-service pods assume."
  value       = aws_iam_role.ledger_service.arn
}

output "push_image_policy_arn" {
  description = "Managed policy that allows pushing to the repository; attach it to the pipeline's role."
  value       = aws_iam_policy.push_image.arn
}
