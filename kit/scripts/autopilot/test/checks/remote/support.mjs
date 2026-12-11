// The remote section the remote check tests read, on top of the sandbox configuration.

import { sandboxConfig } from '../../config/support.mjs';

export const REMOTE = {
  profile: 'autopilot',
  region: 'us-east-1',
  cluster: 'autopilot-checks',
  bucket: 'autopilot-checks-123456789012',
  subnets: ['subnet-0a1b2c3d4e5f60718', 'subnet-0f1e2d3c4b5a69788'],
  securityGroup: 'sg-0123456789abcdef0',
  executionRole: 'arn:aws:iam::123456789012:role/autopilot-check-execution',
  image: '123456789012.dkr.ecr.us-east-1.amazonaws.com/autopilot/example-sandbox:1',
  cpu: 4096,
  memory: 8192,
};

export const remoteConfig = (remote = REMOTE) => ({ ...sandboxConfig(), remote: { ...remote } });
