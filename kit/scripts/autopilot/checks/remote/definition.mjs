// The task definition of a project's remote checks: the family's latest revision is reused only while it holds exactly what the kit registers, else a new one is registered.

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

const AWS_ADDED = ['taskDefinitionArn', 'revision', 'status', 'compatibilities', 'requiresAttributes', 'registeredAt', 'registeredBy'];
const TASK_DEFAULTS = { volumes: [], placementConstraints: [], enableFaultInjection: false };
const CONTAINER_DEFAULTS = { cpu: 0, portMappings: [], environment: [], mountPoints: [], volumesFrom: [], systemControls: [], versionConsistency: 'enabled' };

const same = (left, right) => JSON.stringify(canonical(left)) === JSON.stringify(canonical(right));

const withoutDefaults = (fields, defaults) => Object.fromEntries(Object.entries(fields).filter(([key, value]) => !(Object.hasOwn(defaults, key) && same(value, defaults[key]))));

/** The fields of a described revision that its register call set, without those AWS adds or fills with a default. */
function registeredFields({ containerDefinitions = [], ...task }) {
  const own = Object.fromEntries(Object.entries(withoutDefaults(task, TASK_DEFAULTS)).filter(([key]) => !AWS_ADDED.includes(key)));
  return { ...own, containerDefinitions: containerDefinitions.map((container) => withoutDefaults(container, CONTAINER_DEFAULTS)) };
}

const arnOf = (answer) => answer.json?.taskDefinition?.taskDefinitionArn ?? null;

/** The ARN of a task definition that matches `remote`, registered when the family has none: `{ ok, arn }` or `{ ok: false, reason }`. */
export async function taskDefinition(aws, remote, family) {
  const wanted = wantedDefinition(remote, family);
  const found = await aws(['ecs', 'describe-task-definition', '--task-definition', family], { json: true });
  if (found.ok && arnOf(found) && same(registeredFields(found.json.taskDefinition), wanted)) return { ok: true, arn: arnOf(found) };
  if (!found.ok && !ABSENT.test(found.stderr)) return { ok: false, reason: found.reason };
  const made = await aws(['ecs', 'register-task-definition', '--cli-input-json', aws.parameter(wanted)], { json: true });
  if (!made.ok) return { ok: false, reason: made.reason };
  return arnOf(made) ? { ok: true, arn: arnOf(made) } : { ok: false, reason: 'aws ecs register-task-definition answered with no task definition ARN.' };
}
