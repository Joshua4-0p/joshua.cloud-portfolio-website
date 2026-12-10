import * as cdk from 'aws-cdk-lib';
import { TalkingDrumStack } from '../lib/talking-drum-stack';
import { BlogStack } from '../lib/blog-stack';

const app = new cdk.App();
const env = { account: process.env.CDK_DEFAULT_ACCOUNT, region: 'us-east-1' };
const drum = new TalkingDrumStack(app, 'TalkingDrumStack', { env });
new BlogStack(app, 'BlogStack', { env }).addDependency(drum); // imports its OpsAlertsArn export
