import { describe, it, expect } from 'vitest';
import { App } from 'aws-cdk-lib';
import { Template, Match } from 'aws-cdk-lib/assertions';
import { TalkingDrumStack } from '../lib/talking-drum-stack';

const app = new App({ context: { siteUrl: 'https://example.com', opsEmail: 'ops@example.com', budgetEmail: 'budget@example.com' } });
const t = Template.fromStack(new TalkingDrumStack(app, 'T', { env: { region: 'us-east-1', account: '123456789012' } }));

describe('TalkingDrumStack', () => {
  it('has email and sqs subscriptions', () => {
    t.resourceCountIs('AWS::SNS::Subscription', 3);
    t.hasResourceProperties('AWS::SNS::Subscription', { Protocol: 'email', Endpoint: 'josuefotseu02@gmail.com' });
    t.hasResourceProperties('AWS::SNS::Subscription', { Protocol: 'sqs', RawMessageDelivery: true });
  });
  it('lambda is arm64 node22 3s', () => {
    t.hasResourceProperties('AWS::Lambda::Function', { Architectures: ['arm64'], Runtime: 'nodejs22.x', Timeout: 3, MemorySize: 128 });
  });
  it('table on demand', () => {
    t.hasResourceProperties('AWS::DynamoDB::Table', { BillingMode: 'PAY_PER_REQUEST' });
  });
  it('queue encrypted, 4 days', () => {
    t.hasResourceProperties('AWS::SQS::Queue', { SqsManagedSseEnabled: true, MessageRetentionPeriod: 345600 });
  });
  it('stage throttling 2/10', () => {
    t.hasResourceProperties('AWS::ApiGatewayV2::Stage', {
      DefaultRouteSettings: { ThrottlingRateLimit: 2, ThrottlingBurstLimit: 10 },
    });
  });
  it('GET /drum throttles 20/50', () => {
    t.hasResourceProperties('AWS::ApiGatewayV2::Stage', {
      RouteSettings: { 'GET /drum': { ThrottlingRateLimit: 20, ThrottlingBurstLimit: 50 } },
    });
  });
  it('ops-alerts topic emails the ops address', () => {
    t.resourceCountIs('AWS::SNS::Topic', 2);
    t.hasResourceProperties('AWS::SNS::Topic', { TopicName: 'ops-alerts' });
    t.hasResourceProperties('AWS::SNS::Subscription', { Protocol: 'email', Endpoint: 'ops@example.com' });
  });
  it('hourly canary with 7-day artifact lifecycle', () => {
    t.resourceCountIs('AWS::Synthetics::Canary', 1);
    t.hasResourceProperties('AWS::Synthetics::Canary', { Schedule: { Expression: 'rate(1 hour)' } });
    t.hasResourceProperties('AWS::S3::Bucket', {
      LifecycleConfiguration: { Rules: [Match.objectLike({ ExpirationInDays: 7, Status: 'Enabled' })] },
    });
  });
  it('canary script checks /blog/', () => {
    const canary = Object.values(t.findResources('AWS::Synthetics::Canary'))[0] as any;
    const script: string = canary.Properties.Code.Script;
    expect(script).toContain('"https://example.com/blog/"');
    // Status 200 and the blog index's own <title>, not just the word Blog (every page's footer has it).
    expect(script).toMatch(/blog[\s\S]*status\(\) !== 200[\s\S]*page\.title\(\)\)\.startsWith\('Blog —'\)/);
    expect(script).not.toContain("includes('Blog')");
    expect(script).toContain('The drum has a message for you'); // the home check stays
  });
  it('a failed Amplify build of main emails ops-alerts', () => {
    const rules = Object.values(t.findResources('AWS::Events::Rule')) as any[];
    expect(rules).toHaveLength(1);
    const rule = rules[0].Properties;
    expect(rule.EventPattern).toEqual({
      source: ['aws.amplify'], 'detail-type': ['Amplify Deployment Status Change'],
      detail: { appId: ['d2edrxdeaouf1j'], branchName: ['main'], jobStatus: ['FAILED'] },
    });
    const opsId = Object.entries(t.findResources('AWS::SNS::Topic')).find(([, r]: any) => r.Properties.TopicName === 'ops-alerts')![0];
    expect(rule.Targets).toHaveLength(1);
    expect(rule.Targets[0].Arn).toEqual({ Ref: opsId });
    const tr = rule.Targets[0].InputTransformer;
    expect(tr.InputPathsMap).toMatchObject({ 'detail-appId': '$.detail.appId', 'detail-branchName': '$.detail.branchName', 'detail-jobId': '$.detail.jobId' });
    // One JSON string per line: SNS emails plain lines, not one quoted blob.
    expect(tr.InputTemplate).toBe([
      '"Amplify build FAILED for app <detail-appId>, branch <detail-branchName>, job <detail-jobId>."',
      '"The previous version of the site stays live."',
      '"Details: https://console.aws.amazon.com/amplify/home?region=us-east-1#<detail-appId>/<detail-branchName>/<detail-jobId>"',
    ].join('\n'));
    // EventBridge may publish (only for this rule), and CloudWatch alarms still can now that the topic has a policy.
    const ruleId = Object.keys(t.findResources('AWS::Events::Rule'))[0];
    const stmts = (Object.values(t.findResources('AWS::SNS::TopicPolicy')) as any[])
      .filter((p) => p.Properties.Topics.some((x: any) => x.Ref === opsId)).flatMap((p) => p.Properties.PolicyDocument.Statement);
    const fromEvents = stmts.filter((x) => x.Principal?.Service === 'events.amazonaws.com');
    expect(fromEvents).toEqual([expect.objectContaining({ Effect: 'Allow', Action: 'sns:Publish', Condition: { ArnEquals: { 'aws:SourceArn': { 'Fn::GetAtt': [ruleId, 'Arn'] } } } })]);
    for (const x of fromEvents) expect(x.Condition).toBeTruthy(); // no unconditioned events.amazonaws.com grant
    expect(stmts).toContainEqual(expect.objectContaining({ Effect: 'Allow', Action: 'sns:Publish', Principal: { Service: 'cloudwatch.amazonaws.com' } }));
  });
  it('three alarms to ops-alerts, notBreaching', () => {
    t.resourceCountIs('AWS::CloudWatch::Alarm', 3);
    t.hasResourceProperties('AWS::CloudWatch::Alarm', {
      MetricName: '5xx', Namespace: 'AWS/ApiGateway', Threshold: 1, Period: 300, ComparisonOperator: 'GreaterThanOrEqualToThreshold', TreatMissingData: 'notBreaching',
    });
    t.hasResourceProperties('AWS::CloudWatch::Alarm', {
      MetricName: 'SuccessPercent', Threshold: 100, ComparisonOperator: 'LessThanThreshold', EvaluationPeriods: 1, TreatMissingData: 'notBreaching',
      AlarmActions: Match.anyValue(),
    });
    t.hasResourceProperties('AWS::CloudWatch::Alarm', {
      MetricName: 'Errors', Namespace: 'AWS/Lambda', Threshold: 1, Period: 300, ComparisonOperator: 'GreaterThanOrEqualToThreshold', TreatMissingData: 'notBreaching',
    });
  });
  it('budget $5 monthly with 3 notifications to budget email', () => {
    t.hasResourceProperties('AWS::Budgets::Budget', {
      Budget: Match.objectLike({ CostTypes: Match.objectLike({ IncludeCredit: false, IncludeRefund: false }), BudgetType: 'COST', TimeUnit: 'MONTHLY', BudgetLimit: { Amount: 5, Unit: 'USD' } }),
      NotificationsWithSubscribers: [
        Match.objectLike({ Notification: Match.objectLike({ NotificationType: 'ACTUAL', Threshold: 20 }), Subscribers: [{ SubscriptionType: 'EMAIL', Address: 'budget@example.com' }] }),
        Match.objectLike({ Notification: Match.objectLike({ NotificationType: 'ACTUAL', Threshold: 100 }) }),
        Match.objectLike({ Notification: Match.objectLike({ NotificationType: 'FORECASTED', Threshold: 100 }) }),
      ],
    });
  });
  it('lambda has least-privilege dynamodb actions', () => {
    const policies = Object.values(t.findResources('AWS::IAM::Policy')) as any[];
    const actions = policies.flatMap((p) => p.Properties.PolicyDocument.Statement)
      .flatMap((s: any) => [].concat(s.Action)).filter((a: string) => a.startsWith('dynamodb:'));
    expect(actions.sort()).toEqual(['dynamodb:GetItem', 'dynamodb:UpdateItem']);
  });
  it('cors origins, log retention, table retained, queue policy scoped to topic', () => {
    t.hasResourceProperties('AWS::ApiGatewayV2::Api', {
      CorsConfiguration: Match.objectLike({ AllowOrigins: ['https://example.com', 'http://localhost:3000', 'http://localhost:4321'], MaxAge: 7200 }),
    });
    t.hasResourceProperties('AWS::Logs::LogGroup', { RetentionInDays: 14 });
    t.hasResource('AWS::DynamoDB::Table', { DeletionPolicy: 'Retain' });
    t.hasResourceProperties('AWS::SQS::QueuePolicy', {
      PolicyDocument: { Statement: [Match.objectLike({ Condition: { ArnEquals: { 'aws:SourceArn': Match.anyValue() } } })] },
    });
  });
  it('only the drum-telegraph email subscription is filtered to email=yes', () => {
    const subs = Object.values(t.findResources('AWS::SNS::Subscription')) as any[];
    const email = subs.find((x) => x.Properties.Endpoint === 'josuefotseu02@gmail.com');
    expect(email.Properties.FilterPolicy).toEqual({ email: ['yes'] });
    expect(subs.filter((x) => x.Properties.FilterPolicy)).toHaveLength(1);
    expect(subs.find((x) => x.Properties.Protocol === 'sqs').Properties.FilterPolicy).toBeUndefined();
  });
  it('requires opsEmail and budgetEmail context', () => {
    const mk = (context: any) => () => new TalkingDrumStack(new App({ context }), 'X');
    expect(mk({ siteUrl: 'https://e.com', budgetEmail: 'b@example.com' })).toThrow(/opsEmail/);
    expect(mk({ siteUrl: 'https://e.com', opsEmail: 'o@example.com' })).toThrow(/budgetEmail/);
  });
});
