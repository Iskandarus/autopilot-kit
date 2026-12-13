// The texts of AWS that hold names of the account, each with the script of the fake `aws` that answers it and the reason as an answer and a log may show it.

import { ENTRY, failed, json, stoppedTask } from '../support.mjs';

const ROLE = 'arn:aws:iam::123456789012:role/autopilot-check-execution';
const USER = 'arn:aws:iam::123456789012:user/autopilot-runner';
const denied = (operation, rest) => `An error occurred (AccessDeniedException) when calling the ${operation} operation: ${rest}`;
const neverStarted = (text) => ({ 'ecs describe-tasks': [stoppedTask({ exitCode: null, stopCode: 'TaskFailedToStart', stoppedReason: text })] });
const runTaskFails = (text) => ({ 'ecs run-task': [failed(254, text)] });

const textsOf = ({ profile, cluster, bucket }) => [
  {
    name: 'a profile that is missing',
    scriptOf: (text) => ({ 'ecs describe-task-definition': [failed(253, `\n${text}`)] }),
    text: `The config profile (${profile}) could not be found`,
    reason: 'The config profile (<profile>) could not be found',
  },
  {
    name: 'an upload that is refused',
    scriptOf: (text) => ({ 's3 cp': [failed(1, text)] }),
    text: `upload failed: ./commit.tar.gz to s3://${bucket}/checks/x.tar.gz An error occurred (AccessDenied) when calling the PutObject operation: Access Denied`,
    reason: 'upload failed: ./commit.tar.gz to s3://<bucket>/checks/x.tar.gz An error occurred (AccessDenied) when calling the PutObject operation: Access Denied',
  },
  {
    name: 'a role that may not be passed',
    scriptOf: (text) => ({ 'ecs register-task-definition': [failed(254, text)] }),
    text: denied('RegisterTaskDefinition', `User: ${USER} is not authorized to perform: iam:PassRole on resource: ${ROLE}`),
    reason: denied('RegisterTaskDefinition', 'User: arn:aws:iam::<account>:user/<hidden> is not authorized to perform: iam:PassRole on resource: <executionRole>'),
  },
  {
    name: 'an image that is not found',
    scriptOf: neverStarted,
    text: 'CannotPullContainerError: pull image manifest has been retried 5 time(s): failed to resolve ref 123456789012.dkr.ecr.us-east-1.amazonaws.com/autopilot/example-sandbox:1: not found',
    reason: 'CannotPullContainerError: pull image manifest has been retried 5 time(s): failed to resolve ref <account>.dkr.ecr.us-east-1.amazonaws.com/autopilot/example-sandbox:1: not found',
  },
  {
    name: 'a subnet that does not exist',
    scriptOf: runTaskFails,
    text: "An error occurred (InvalidParameterException) when calling the RunTask operation: The subnet ID 'subnet-0a1b2c3d4e5f60718' does not exist",
    reason: "An error occurred (InvalidParameterException) when calling the RunTask operation: The subnet ID '<subnet>' does not exist",
  },
  {
    name: 'a security group and a cluster named by their words',
    scriptOf: runTaskFails,
    text: `The security group sg-0123456789abcdef0 of the cluster "${cluster}" is not in the VPC`,
    reason: 'The security group <securityGroup> of the cluster "<cluster>" is not in the VPC',
  },
  {
    name: 'a cluster that may not be used',
    scriptOf: runTaskFails,
    text: denied('RunTask', `User: ${USER} is not authorized to perform: ecs:RunTask on resource: arn:aws:ecs:us-east-1:123456789012:cluster/${cluster}`),
    reason: denied('RunTask', 'User: arn:aws:iam::<account>:user/<hidden> is not authorized to perform: ecs:RunTask on resource: arn:aws:ecs:us-east-1:<account>:cluster/<cluster>'),
  },
  {
    name: 'the command line of a call that was ended',
    scriptOf: runTaskFails,
    text: `Command failed: node supervise.mjs {"command":"aws","args":["ecs","stop-task","--cluster","${cluster}","--profile","${profile}","--region","us-east-1"]}`,
    reason: 'Command failed: node supervise.mjs {"command":"aws","args":["ecs","stop-task","--cluster","<cluster>","--profile","<profile>","--region","us-east-1"]}',
  },
];

/** The texts with the names of an entry that has `fields` over its own; the reasons are the same for every entry. */
export const hiddenWith = (fields) => textsOf({ ...ENTRY, ...fields }).map(({ name, scriptOf, text, reason }) => ({ name, text, script: scriptOf(text), reason }));

export const HIDDEN = hiddenWith({});

const ACROSS = `${'x'.repeat(294)}123456789012 and more`;

/** An account number that starts at character 295, in each place a reason is cut. */
export const CUT = [
  { name: 'the last line of stderr', text: ACROSS, script: { 's3 cp': [failed(1, `upload failed\n${ACROSS}`)] } },
  { name: 'the reason a task stopped for', text: ACROSS, script: neverStarted(ACROSS) },
  { name: 'a failure of run-task', text: ACROSS, script: { 'ecs run-task': [json({ tasks: [], failures: [{ reason: ACROSS }] })] } },
];
