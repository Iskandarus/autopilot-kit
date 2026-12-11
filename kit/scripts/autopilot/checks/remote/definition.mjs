// The task definition of a project's remote checks: the family's latest revision is reused while it matches the configuration, else a new one is registered.

export const CONTAINER = 'check';
export const LOG_GROUP = '/autopilot/checks';

const ABSENT = /Unable to describe task definition/i;

/** The family, the started-by mark and the log stream prefix of the project's tasks. */
export const familyOf = (project) => `autopilot-${project.replace(/[^\w-]/g, '-')}`;

export function wantedDefinition(remote, family) {
  return {
    family,
    requiresCompatibilities: ['FARGATE'],
    networkMode: 'awsvpc',
    cpu: String(remote.cpu),
    memory: String(remote.memory),
    executionRoleArn: remote.executionRole,
    containerDefinitions: [{
      name: CONTAINER,
      image: remote.image,
      essential: true,
      logConfiguration: { logDriver: 'awslogs', options: { 'awslogs-group': LOG_GROUP, 'awslogs-region': remote.region, 'awslogs-stream-prefix': family } },
    }],
  };
}

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical(value[key])]));
}

const shapeOf = ({ family, requiresCompatibilities, networkMode, cpu, memory, executionRoleArn, containerDefinitions = [] }) => JSON.stringify(canonical({
  family,
  requiresCompatibilities,
  networkMode,
  cpu,
  memory,
  executionRoleArn,
  containers: containerDefinitions.map(({ name, image, essential, logConfiguration }) => ({ name, image, essential, log: { driver: logConfiguration?.logDriver, options: logConfiguration?.options } })),
}));

const arnOf = (answer) => answer.json?.taskDefinition?.taskDefinitionArn ?? null;

/** The ARN of a task definition that matches `remote`, registered when the family has none: `{ ok, arn }` or `{ ok: false, reason }`. */
export async function taskDefinition(aws, remote, family) {
  const wanted = wantedDefinition(remote, family);
  const found = await aws(['ecs', 'describe-task-definition', '--task-definition', family], { json: true });
  if (found.ok && arnOf(found) && shapeOf(found.json.taskDefinition) === shapeOf(wanted)) return { ok: true, arn: arnOf(found) };
  if (!found.ok && !ABSENT.test(found.stderr)) return { ok: false, reason: found.reason };
  const made = await aws(['ecs', 'register-task-definition', '--cli-input-json', aws.parameter(wanted)], { json: true });
  if (!made.ok) return { ok: false, reason: made.reason };
  return arnOf(made) ? { ok: true, arn: arnOf(made) } : { ok: false, reason: 'aws ecs register-task-definition answered with no task definition ARN.' };
}
