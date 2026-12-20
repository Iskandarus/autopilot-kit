// What the names of an account give a run: its machine in the queue, the registry of its images, and how those names are hidden in a text when they came from the machine's file, each as the name of its field, so whoever has the file finds the value.

const exactly = (name) => name.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');
const all = (pattern) => new RegExp(pattern, 'gi');

const SLASH = String.raw`(?:\\?/|%2F)`;
const COLON = '(?::|%3A)';
const IAM_ARN = `arn${COLON}aws[a-z-]*${COLON}(?:iam|sts)${COLON}{2}`;
const IAM_PART = String.raw`(?:[\w+=@-]|${SLASH}|%(?:2B|3D|40))`;
const SEPARATOR = '(?:[,.]|%2C)';
const IN_IAM_NAME = `(?!${SEPARATOR}*arn${COLON}aws)(?:${IAM_PART}|${SEPARATOR}+(?=${IAM_PART}))`;
const NAME_ENDS = String.raw`(?![\w@-]|[.+]\w)`;
const BETWEEN = String.raw`(?:[^\w\n]|%[0-9a-f]{2}){1,8}`;
const CLUSTER_WORD = `(?:task|service|container-instance)${SLASH}|cluster(?:s|Name)?${BETWEEN}`;
const PROFILE_WORD = `profiles?${BETWEEN}`;

/** What hides the names of the complete section `remote` in a text; the profile and the cluster, which are ordinary words, only where a text names them as such. */
export function namesHider({ executionRole, bucket, subnets, securityGroup, cluster, profile }) {
  const account = executionRole.split(':')[4];
  const rules = [
    [`${exactly(executionRole)}(?!${IN_IAM_NAME})`, '<executionRole>'],
    [String.raw`(${IAM_ARN}\d{12}${COLON}[a-z-]+${SLASH})(?:${IN_IAM_NAME})+`, '$1<hidden>'],
    [String.raw`(${IAM_ARN})\d{12}`, '$1<account>'],
    [
      `(?:(${CLUSTER_WORD})${exactly(cluster)}|(${PROFILE_WORD})${exactly(profile)})${NAME_ENDS}`,
      (_, clusterWord, profileWord) => (clusterWord ? `${clusterWord}<cluster>` : `${profileWord}<profile>`),
    ],
    [exactly(bucket), '<bucket>'],
    ...subnets.map((subnet) => [subnet, '<subnet>']),
    [securityGroup, '<securityGroup>'],
    [account, '<account>'],
  ].map(([pattern, name]) => [all(pattern), name]);
  return (text) => rules.reduce((value, [pattern, name]) => value.replace(pattern, name), text);
}

/** The name of the machine the `remote` section sends its runs to: the cloud, the account and the region. */
export const machineOf = ({ executionRole, region }) => `aws/${executionRole.match(/:(\d{12}):/)[1]}/${region}`;

/** The registry of the account in its region, as ECR names it. */
export function registryOf({ executionRole, region }) {
  const [, partition, , , account] = executionRole.split(':');
  return `${account}.dkr.ecr.${region}.amazonaws.com${partition === 'aws-cn' ? '.cn' : ''}`;
}
