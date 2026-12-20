# Clouds compared for the heavy checks of a project

For one job of 8 vCPU and 16 GB on Linux x86_64, AWS Fargate Spot is the cheapest managed cloud at about 0.129 USD an hour, against about 0.395 on demand, 0.634 on Google Cloud Run jobs, 0.455 on Azure Container Instances and 0.959 on Azure Container Apps jobs; a rented server of the same size is about 16.49 EUR a month whatever it runs. This is a reading of price lists and documentation on 2026-12-20, not a measurement: nothing here was run, and only AWS Fargate has an account behind it. The comparison is the ground of the owner's decision of 2026-12-20: besides AWS, the kit offers a script of the user's own that keeps the contract of a provider, and a Linux server over SSH with Docker. No other cloud is built in; a user of another cloud reaches it through the script.

## How it was read

All pages were read on 2026-12-20. Prices are list prices in USD, those of Hetzner in EUR, each in the region named in its row (us-east-1 for AWS, us-central1 for Google, westeurope for Azure). Shell tools and web search could not write files, so everything is from pages and search snippets. "Computed" is arithmetic on the unit prices of the row; "not published" means that the page read did not say.

Prices from secondary sites or snippets, not from the cloud's own page:

- AWS Fargate on demand: the unit prices of 0.04048 per vCPU-hour and 0.004445 per GB-hour come from secondary sources; the AWS page gave the per-second figures 0.000011244 and 0.000001235.
- AWS Fargate Spot: 0.01323 per vCPU-hour and 0.001453 per GB-hour come from vmprices.com; the Spot table of AWS did not load, and its page says only "up to 70%" off. The price file of AWS itself, read the same day for [fargate-spot-agent-office-suite.md](fargate-spot-agent-office-suite.md), gives 0.01274894 and 0.00139993, so 0.124 an hour (computed).
- Fly.io performance-8x at 0.3667 per hour comes from a search snippet of the pricing page; the documentation page read did not list it.
- Azure prices did not render on the pages, so the Azure retail price API gave them; the unit meaning of the Container Apps dedicated rates is a reading of the author.

## The table

| Candidate | Price for 1 h | Free grant, minimum billing | Size and run limit | Start time |
|---|---|---|---|---|
| AWS Fargate on demand | 8 * 0.04048 + 16 * 0.004445 = 0.395 (computed) | none on the page; 1 min minimum, per second | 8 vCPU takes 16 to 60 GB; storage 20 GB by default, up to 200 GB; run limit not published | 25 to 40 s, median about 33 s in a GitHub issue; blogs say 20 to 60 s |
| AWS Fargate Spot | 8 * 0.01323 + 16 * 0.001453 = 0.129 (computed) | same | same; capacity can be missing at high demand | same |
| Google Cloud Run jobs | 8 * 0.000018 * 3600 + 16 * 0.000002 * 3600 = 0.634 (computed); no spot | 240,000 vCPU-s and 450,000 GiB-s a month; 1 min minimum, rounded up to 100 ms | 8 vCPU takes 4 to 32 GiB; at most 168 h, 10 min by default | no Google figure; 90 to 120 s in a forum, median 93 s over 400 runs in a GitHub issue |
| Azure Container Apps jobs | Dedicated D8 profile: 8 * 0.080859 + 32 * 0.006638 + 0.10 = 0.959 (computed) | 180,000 vCPU-s and 360,000 GiB-s a month, consumption only; per second | the consumption profile stops at 4 vCPU and 8 GiB, so 8 vCPU needs Dedicated D8 (8 vCPU, 32 GiB); replica timeout not published | not published |
| Azure Container Instances | 8 * 0.0466 + 16 * 0.00511 = 0.455 (computed); Spot is capped at 4 vCPU and 16 GB, so unusable | none; per second from the first image pull until stop | up to 31 vCPU and 240 GB; capacity warning above 4 vCPU and 16 GB; 100 cores a region by default; run limit not published | not published; blogs say 15 to 60 s |
| Own machine over SSH with Docker | Hetzner CX43 (8 vCPU, 16 GB) 0.0264 EUR an hour, 16.49 EUR a month at most; CPX42 0.0953 EUR an hour; OVH VPS-4 (8 vCores, 24 GB) from 23.37 USD a month | Hetzner: the hour is rounded up and the machine is billed while powered off, until deleted; OVH terms not read | the whole machine; no cap from the provider | SSH plus an image pull; not published |
| Fly.io Machines | performance-8x (8 dedicated vCPU, 16 GB) 0.3667 an hour, regional range 0.3444 to 0.5564 | free plan of 5 USD, with no performance Machines; per second | 8 vCPU and 16 GB listed; run limit not published | a stopped Machine starts "well under a second"; a new one with an image pull not published |

Modal was left out: it needs a Python SDK, and its sandbox rate (0.00003942 per core-second and 0.00000667 per GiB-second, so 0.952 an hour for 4 cores and 16 GiB, computed) is not clearly better.

| Candidate | How a run starts | Exit code and log | Input archive | Stop and leftovers | One-time setup |
|---|---|---|---|---|---|
| AWS Fargate (both) | `aws ecs run-task` with `--overrides` for the command and the environment, then `aws ecs wait tasks-stopped`; Spot adds `--capacity-provider-strategy capacityProvider=FARGATE_SPOT,weight=1` | `describe-tasks` gives the exit code of each container, `stopCode` and `stoppedReason`; the log is in CloudWatch through awslogs, read with `aws logs get-log-events`, delay not published; a Spot interruption shows as `SpotInterruption`, with SIGTERM 2 min before | a presigned S3 URL in an environment variable; the task role can also read S3 | `aws ecs stop-task` (SIGTERM, SIGKILL after 30 s); a stopped task is visible for 1 h; the log group, the task definition and the image stay | account, subnet and security group, cluster, task definition, execution role, task role, ECR, log group, the Fargate vCPU quota (default not read), and for Spot the capacity provider on the cluster |
| Google Cloud Run jobs | `gcloud run jobs execute JOB --region R --wait --args A,B --update-env-vars K=V --task-timeout 20m` | success is every task exiting 0; how gcloud reports the exit code is not stated on the page; the log is in Cloud Logging, delay not published | a GCS signed URL in an environment variable (`gcloud storage sign-url`: 12 h at most, 7 days with a key file) | `gcloud run jobs executions cancel` (SIGTERM, about 10 s, then SIGKILL); the list keeps the last 1,000 executions; logs, the job and the image stay | project, billing, APIs, Artifact Registry, the job created once, a service account, IAM roles; max retries set to 0 (the default is 3) |
| Azure Container Apps jobs | `az containerapp job start -n J -g G --args ... --command ... --env-vars K=V` | a non-zero exit marks the execution failed; `az containerapp job execution show` gives the status; the log is a Log Analytics query, and `job logs show` is in Preview for one replica; delay not published | a Blob SAS URL in an environment variable | `az containerapp job stop`; the execution history, the Log Analytics workspace, the environment and the dedicated profile stay | subscription, resource group, environment, Log Analytics, the Dedicated D8 profile, registry, the Container Apps Jobs Operator role, cores quota |
| Azure Container Instances | `az container create -g G -n N --image I --cpu 8 --memory 16 --restart-policy Never --command-line "..." --environment-variables K=V` | `az container show` for the exit code (the field name is from memory, not read); `az container logs` is limited to 4 MB while running and, after a stop, to 16 KB or 1,000 lines | a Blob SAS URL, or an Azure Files volume | `az container delete`; the resource group stays until deleted | resource group, registry or public image, quota |
| Own machine over SSH with Docker | `ssh host docker run --rm --cpus 8 --memory 16g -e K=V image cmd` | ssh returns the remote exit code and the log streams live on stdout | `scp` or `rsync`, a pipe over ssh, or a signed URL | `docker kill`; images, volumes and caches pile up without a prune | server, Docker, an ssh key, the docker group, a firewall |
| Fly.io Machines | `fly machine run IMAGE cmd --rm --env K=V --vm-size performance-8x` | the exit code was not found in the documents read, and `--rm` deletes the Machine; the log is `fly logs`, retention not published | any HTTPS URL | `fly machine stop` or destroy | organisation, card, app, flyctl token |

## Notes on each candidate

AWS Fargate fits the contract directly: the exit code, the stop reason and the times are in the API. Its weak points are a heavy one-time setup (roles and network) and a start of about 30 s. Spot adds interruptions, which map to "refused" or a retry, not to "fail". No run limit is published, so the limit is enforced on the client by calling stop-task. Stopped tasks drop out of listings, so the exit code is read at once.

Google Cloud Run jobs is the closest fit after AWS: 8 vCPU and 16 GiB are allowed, the timeout reaches 7 days and a signed URL is easy. The hard parts are a start of about 90 s (community reports only), a writable filesystem that is memory and counts against the 16 GiB, default retries of 3 that would repeat a failing check, and no documented way to read the exit code from the command line (the execution JSON is the way). The log delay is not published, so the log is read after a short wait.

Azure Container Apps jobs is hard: the serverless profile stops at 4 vCPU and 8 GiB, and 8 vCPU needs a Dedicated profile with its management fee and node scaling. Cost and start time are unclear, the log goes through Log Analytics with an unknown delay, and the setup is long.

Azure Container Instances runs 8 vCPU and 16 GB at a fair price and starts per run with plain flags. After a stop its log keeps only 16 KB or 1,000 lines, so the log must be streamed live or sent to Log Analytics. The restart policy `Never` may still restart a container after a non-zero exit, which would break a `fail` verdict. Spot is capped at 4 vCPU, and the way to read the exit code was not in the pages read.

An own machine over SSH is the cheapest and simplest: the exit code and the log come back in the same ssh call with no delay. The hard parts are that the host is shared, so cleanup, concurrency and disk are the user's job, and that the limit must be enforced by the kit (`timeout` plus `docker kill`). A paid server counts as running until the user deletes it, and Hetzner's hourly billing rounds up to a whole hour. Both Hetzner plans of 8 vCPU and 16 GB showed "currently unavailable" on the page read.

Fly.io Machines is not clearly better here: the exit code is not documented, `--rm` removes the evidence, the price of the 8x size is not on the page that could be read, and the setup needs an app. It is reached through the script of the user's own.

## What was decided

The order the comparison recommended was: the script of the user's own, a built-in SSH with Docker, Cloud Run jobs, Azure Container Instances, and Azure Container Apps jobs last, with Fly.io and Modal only through the script. On 2026-12-20 the owner chose the first two: the script of the user's own and a Linux server over SSH with Docker, beside AWS Fargate. No other cloud is built in, because each built-in cloud costs its own code, tests and upkeep, and only AWS can be tried for real. The script covers any other cloud, and the server can be tried on a real machine.

## Limits

- The AWS Spot table and the quota defaults did not load. The Spot price in the table is from a secondary site; the price file of AWS read for [fargate-spot-agent-office-suite.md](fargate-spot-agent-office-suite.md) is a little lower, and no quota is given.
- Reading the exit code was not documented for Cloud Run, Container Instances or Fly.io.
- The log delay is not published for any cloud.
- The maximum run of Fargate and Container Instances, the replica timeout of Container Apps, the start time of Container Apps and Container Instances, and the start of a new Fly.io Machine are not published.
- The start times of Fargate and Cloud Run are from a few community reports, not from the clouds.
- Prices change; these are the list prices of one day.

## Sources

All read on 2026-12-20.

- AWS: [Fargate pricing](https://aws.amazon.com/fargate/pricing/), [Fargate tasks](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/fargate-tasks-services.html), [Fargate capacity providers](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/fargate-capacity-providers.html), [stop-task](https://docs.aws.amazon.com/cli/latest/reference/ecs/stop-task.html), [stopped task errors](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/stopped-task-errors.html).
- Secondary, for AWS: [Spot price on vmprices.com](https://vmprices.com/serverless/fargate/), [Fargate start time in a GitHub issue](https://github.com/Silver-Salmon-Consulting/aws-infrastructure-templates/issues/17).
- Google Cloud Run: [pricing](https://cloud.google.com/run/pricing), [CPU](https://docs.cloud.google.com/run/docs/configuring/jobs/cpu), [task timeout](https://docs.cloud.google.com/run/docs/configuring/task-timeout), [container contract](https://docs.cloud.google.com/run/docs/container-contract), [create jobs](https://docs.cloud.google.com/run/docs/create-jobs), [gcloud run jobs execute](https://docs.cloud.google.com/sdk/gcloud/reference/run/jobs/execute), [gcloud storage sign-url](https://docs.cloud.google.com/sdk/gcloud/reference/storage/sign-url); secondary: [job start time in a GitHub issue](https://github.com/bogdan-alexandrescu/SwarmCloud/issues/220).
- Azure Container Apps: [jobs](https://learn.microsoft.com/en-us/azure/container-apps/jobs), [containers](https://learn.microsoft.com/en-us/azure/container-apps/containers), [workload profiles](https://learn.microsoft.com/en-us/azure/container-apps/workload-profiles-overview), [az containerapp job](https://learn.microsoft.com/en-us/cli/azure/containerapp/job), [pricing](https://azure.microsoft.com/en-us/pricing/details/container-apps/).
- Azure Container Instances: [resource and quota limits](https://learn.microsoft.com/en-us/azure/container-instances/container-instances-resource-and-quota-limits), [restart policy](https://learn.microsoft.com/en-us/azure/container-instances/container-instances-restart-policy), [FAQ](https://learn.microsoft.com/en-us/azure/container-instances/container-instances-faq), [az container](https://learn.microsoft.com/en-us/cli/azure/container).
- Azure prices: the [retail prices API](https://prices.azure.com/api/retail/prices), for Container Apps and Container Instances in westeurope.
- Fly.io: [pricing](https://docs.fly.io/about/pricing), [machine run](https://docs.fly.io/flyctl/machine-run/), [machines resource](https://docs.fly.io/machines/api/machines-resource), [machines overview](https://docs.fly.io/machines/overview/), and the price of performance-8x from a search snippet of [fly.io/pricing](https://fly.io/pricing/).
- Modal: [pricing](https://modal.com/pricing), [resources](https://modal.com/docs/guide/resources).
- Servers: [Hetzner cost-optimized](https://www.hetzner.com/cloud/cost-optimized), [Hetzner regular performance](https://hetzner.com/cloud/regular-performance), [Hetzner billing FAQ](https://docs.hetzner.com/cloud/billing/faq/), [OVHcloud VPS](https://www.ovhcloud.com/en/vps/).
