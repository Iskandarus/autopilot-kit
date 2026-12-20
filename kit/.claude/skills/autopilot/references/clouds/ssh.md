# A Linux server over SSH

The provider `ssh` of the remote checks: each run is a one-off container in the Docker of a Linux server this computer reaches with `ssh`. It is the provider of a `remote` section with `"provider": "ssh"`. How a project chooses where its checks run, what its gates answer and what the container gets is in [remote-checks.md](../remote-checks.md); this file holds what is of the server alone.

## What the owner sets up

The kit installs nothing on the server, makes no key and opens no file of `~/.ssh`. On the server:

- Docker Engine, with the `docker-init` it brings, and a POSIX `sh` with `date`. Docker from the snap of Ubuntu does not do: it cannot read the hidden folder of a run;
- one user for the runs, with a home that can be written to and the right to use Docker (the group `docker`). That right is as good as root on the server, so take a server of your own for this and not one that holds something else;
- the public key of this computer in the `authorized_keys` of that user;
- the room and the cores of as many runs as the section allows at once.

On this computer:

- `ssh` and `scp` of OpenSSH on the PATH (Windows 10 and later, macOS and Linux have them);
- an entry in `~/.ssh/config` whose name the section gives as `host`. The port, the user, the address and the key stand there and nowhere else:

```
Host build-box
  HostName 203.0.113.5
  Port 22
  User checks
  IdentityFile ~/.ssh/build_box
```

- the key with no passphrase, or with one an agent holds, and the server known: connect once by hand, compare the fingerprint and accept it. To check all of it, this command has to print the parts `Client` and `Server` and ask nothing:

```
ssh -o BatchMode=yes -o StrictHostKeyChecking=yes build-box docker version
```

## The section

The complete section, for a private repository:

```json
"remote": { "provider": "ssh", "host": "build-box", "image": "autopilot/example:1", "cpu": 8192, "memory": 16384 }
```

The short form, for a public one, with the entry of `cloud-accounts.json` it names (see The short form in [remote-checks.md](../remote-checks.md)):

```json
"remote": { "provider": "ssh", "account": "server", "image": "autopilot/example:1" }
```

```json
{ "server": { "provider": "ssh", "host": "build-box", "cpu": 8192, "memory": 16384, "vcpuAtOnce": 16 } }
```

| Field | What it is |
| --- | --- |
| `host` | a name `ssh` knows, best a `Host` of `~/.ssh/config`, with a user before it or none (`checks@build-box`): letters, digits, `.`, `-` and `_`, two characters at least. A port stands in `~/.ssh/config` |
| `image` | a repository with a tag or a digest, and with its registry when it has one, in both forms of the section |
| `cpu`, `memory` | the `--cpus` and the `--memory` of the container: `cpu` a multiple of 256, 1024 being one vCPU, and `memory` in MiB, 128 at least. Docker refuses more cores than the server has |
| `vcpuAtOnce` | how many vCPU the server takes at once for the runs of this computer. Without it that is the `cpu` of one run, so the runs go one at a time |

The place of a run in the queue of the machine is `cloud:ssh/<host>`, in small letters and without the user, so all projects that name one host share one queue and its strictest `vcpuAtOnce`. Two names for one server are two queues, so name it the same everywhere.

## The image

The container runs the image of the checks as it is (see The image in [remote-checks.md](../remote-checks.md)); one that runs on AWS runs here with no change on an x86-64 server. The image has to be for the processor of the server: the one of AWS is `linux/amd64`, and on an ARM server every run of it is refused with `Exec format error`. The server has it already or pulls it when a run needs it, with the rights the Docker of that user has; the kit never sends one. With no registry, build it in the Docker of the server from this computer, which needs the `docker` command here but no Docker Engine:

```
docker -H ssh://build-box build -t autopilot/<project>:<tag> scripts/autopilot/checks/remote/image
```

The server keeps the image it has for a tag, so a changed image gets a new tag. Nothing removes an old one: do it by hand (`docker image rm`).

## Price and limits

The kit costs nothing here; the server does. On 2026-12-20 a rented server of 8 vCPU and 16 GB was listed from 0.0264 EUR an hour and at most 16.49 EUR a month (Hetzner CX43), with the note that it was not available that day. Such a server is billed until it is deleted, also while it stands still, so one that runs a few checks a day costs more than AWS Fargate Spot and one that is busy all day costs less.

- Runs that another computer starts on the same server are not counted, and neither is anything else that runs on it.
- A container the server itself ends, as at a reboot, reads as `fail` with the code Docker has for it (143, 137 or 255), as a command that was killed does. One that ran out of its memory reads as `fail` with 137, and the log says that it did.
- A short check makes 4 connections and every further look, one in 10 seconds, makes one more. A firewall or a `fail2ban` that counts connections has to let this address through.
- The archive and the pull of an image have 20 minutes each. Pull a large image once by hand.
- Docker keeps the last 1 to 2 GB of the log of a container and drops no line of it, whatever size and `mode` the `daemon.json` of the server sets. With a `max-buffer-size` among its `log-opts` Docker refuses every run, so take it out there. The log has 5 minutes to come over at the end of a run, and its last 64 MiB are kept, with a first line that says how much was cut.
- The container has the defaults of Docker: its network, no privileged mode, no socket of Docker and no mount but the archive, which it can only read.

## What a run does

The part of the server in What a run does in [remote-checks.md](../remote-checks.md), with the place of the run held from step 2 on. Before the start the place is marked for the 20 minutes of the pull, the limit and the 13 minutes one more look, the stop and the end may take, and anew once the start has answered or failed, for the limit and those 13 minutes. A look past the limit that fails marks it for 13 more minutes. When the answer to the start was lost, the pull counts each time. Every call has `-o BatchMode=yes -o StrictHostKeyChecking=yes -o ConnectTimeout=10 -o ServerAliveInterval=10 -o ServerAliveCountMax=3 -o ForwardAgent=no -o ClearAllForwardings=yes`, and `ssh` has `-T` besides, so nothing ever asks or waits for a person. A command line to the server holds only letters, digits, `.`, `-` and `/`, and the words of the project travel in a file, each in single quotes.

1. Refuses a command with a word longer than the 131071 bytes Linux takes, before its place and before any call.
2. Sends one folder, `.autopilot-run-<container>`, into the home with `scp -r`: the archive, `server.sh` and `given.sh` with the size, the image and the words of the container. The container is named for the run, `autopilot-<project>-<12 hex>`.
3. `sh .autopilot-run-<container>/server.sh start` makes the folder private, removes the runs left behind, pulls the image when it is not there and starts the container detached, with the label `autopilot.until`: the time of the server then, the limit and 10 minutes.
4. The container runs `wrappers/local-archive.mjs` with the `node` of the image: it serves the mounted archive on a loopback address of its own and runs `/opt/autopilot/entrypoint.mjs`, so the container contract holds as it stands.
5. `server.sh look` every 10 seconds gives the state of the container, and once it ended its exit code and its whole log. The exit code is the one Docker has, never that of `ssh` or of the script.
6. Past the limit, counted from the answer to the start so that a pull does not count, `server.sh stop` ends the container and brings its log, and the answer is `timedOut`. A container that its own entrypoint ended at the limit first is `timedOut` too.
7. Whatever the end, `server.sh end` removes the folder and the container.

`capacity` in the answer is `ssh`, and `containerMs` in the history the time from the start of the container to its end by the clock of the server.

**When the connection drops**, the container goes on: nothing on the server hangs on a connection. Six looks that fail in a row, about a minute or more, end the run as `refused` with the container named. When the answer to the start is lost, the looks say whether the container is there: one that runs goes on, and for one that is not there the folder is removed, without which none can start any more. When the folder cannot be removed either, the container is named, since a pull that goes on can still start it.

**What is refused**, with the last line of `ssh`, `scp` or Docker as the reason: a host key that is unknown or changed, a login that needs a password or a passphrase, no Docker or no right to use it, an image that cannot be pulled, and a container that cannot be started. A container Docker says ended with no moment of its start never ran, so it is refused too, whatever its code, and so is one where the `node` of the image could not be started: the image holds none, is for another processor or does not let it run. In a line of `ssh` the address behind the name is shown as the name, and the home folder before the folder of a run, `.ssh` or `.docker` as `~`.

**What is left behind.** `taskLeft` is the name of a container that could not be ended and may still run; it ends itself at its limit. The next start by any run on that server removes every container of the kit whose `autopilot.until` has passed, with its folder in that home, and nothing else: no image, no volume of another container, no container without that label. To end one by hand: `ssh build-box sh .autopilot-run-<container>/server.sh end`, or `ssh build-box docker rm --force <container>` when its folder is gone already; `ssh build-box docker ps --all --filter label=autopilot.until` lists them. A folder a copy left half sent is named in the log of the run when it could not be removed, and no start removes it: `ssh build-box rm -r .autopilot-run-<container>`. A step killed outright before its container started leaves its folder too, and no log names it: `ssh build-box ls -a` lists the folders.

## The names of the account

With the short form the host is shown as `<host>` in every answer and log of a run, the output of the container included, wherever it stands as a word of its own, in any letter case, with its user and without. So give the server a name that is no ordinary word: with a host called `server` every `server` in a log becomes `<host>`, and an output of `run cloud --out` that holds the word is not brought back. The user, the port and the address of `~/.ssh/config` are unknown to the kit; a user can stand in a line of `ssh` before the host (`checks@<host>: Permission denied`), and in a path that is not shortened to `~`.

`resources.mjs list` and the history name the host, so their output is not copied into a pull request, an issue or a comment.

## The check on a real server

The tests of the kit use a stand-in for the server. `kit/scripts/autopilot/live/ssh/real-server.mjs`, in the repository of the kit and in no project, runs the provider on a real one and is started by name.
