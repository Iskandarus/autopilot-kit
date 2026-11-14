// The task of a chat alone in the main folder under test: issue 42 on ops/demo-here, with a fake service whose roadmap holds its row.

import { mainFolder } from '../support/sandbox.mjs';
import { connect } from '../../service/api.mjs';
import { fakeService } from '../support/fake-service.mjs';

export const ISSUE = 42;
export const BRANCH = 'ops/demo-here';
export const PR = 7;

export const serviceWithRow = (status) => fakeService({ rows: [{ issue: ISSUE, title: 'Demo', status }] });

export const contextOf = (service, folder = mainFolder()) => ({ ...folder, service: connect({ url: service.url, token: service.token }) });
