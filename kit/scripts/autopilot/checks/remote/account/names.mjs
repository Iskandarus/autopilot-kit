// Hides the names of an account that came from the machine's file: each becomes the name of its field, so whoever has the file finds the value.

const exactly = (name) => name.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');
const all = (pattern) => new RegExp(pattern, 'gi');

const IAM_NAME = String.raw`[\w+=,.@/-]*[\w+=@/-]`;
const IAM_NAME_ENDS = String.raw`(?![\w+=@/-]|[,.][\w+=@/-])`;
const NAME_ENDS = String.raw`(?![\w@-]|[.+]\w)`;
const BETWEEN = String.raw`[^\w\n]{1,5}`;

/** What hides the names of the complete section `remote` in a text; the profile and the cluster, which are ordinary words, only where a text names them as such. */
export function namesHider({ executionRole, bucket, subnets, securityGroup, cluster, profile }) {
  const account = executionRole.split(':')[4];
  const rules = [
    [all(`${exactly(executionRole)}${IAM_NAME_ENDS}`), '<executionRole>'],
    [all(String.raw`(arn:[\w-]+:(?:iam|sts)::${account}:(?:[a-z]+-)?(?:user|role)/)${IAM_NAME}`), '$1<hidden>'],
    [all(exactly(bucket)), '<bucket>'],
    ...subnets.map((subnet) => [all(subnet), '<subnet>']),
    [all(securityGroup), '<securityGroup>'],
    [all(String.raw`(?<!\d)${account}(?!\d)`), '<account>'],
    [all(`(task/|cluster${BETWEEN})${exactly(cluster)}${NAME_ENDS}`), '$1<cluster>'],
    [all(`(profiles?${BETWEEN})${exactly(profile)}${NAME_ENDS}`), '$1<profile>'],
  ];
  return (text) => rules.reduce((value, [pattern, name]) => value.replace(pattern, name), text);
}
