import { describe, it, expect } from 'vitest';
import { App } from 'aws-cdk-lib';
import { Template, Match } from 'aws-cdk-lib/assertions';
import { HttpMethod } from 'aws-cdk-lib/aws-apigatewayv2';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import { BlogStack } from '../lib/blog-stack';
import { ADMIN_ROUTES } from '../lambda/blog/admin-routes';

const env = { region: 'us-east-1', account: '123456789012' };
const t = Template.fromStack(new BlogStack(
  new App({ context: { siteUrl: 'https://example.com', adminUrl: 'https://admin.example.net' } }), 'B', { env }));

const apis = (): Record<string, any> => t.findResources('AWS::ApiGatewayV2::Api');
const apiByName = (name: string) => Object.values(apis()).find((a) => a.Properties.Name === name)!.Properties;
const clients = () => Object.values(t.findResources('AWS::Cognito::UserPoolClient')).map((c: any) => c.Properties);

describe('BlogStack', { timeout: 30_000 }, () => { // each new BlogStack bundles its Lambdas with esbuild
  it("table is on-demand with PITR, TTL 'ttl', GSI1 and GSI2", () => {
    t.hasResourceProperties('AWS::DynamoDB::Table', {
      BillingMode: 'PAY_PER_REQUEST',
      PointInTimeRecoverySpecification: { PointInTimeRecoveryEnabled: true },
      TimeToLiveSpecification: { AttributeName: 'ttl', Enabled: true },
      GlobalSecondaryIndexes: Match.arrayWith([
        Match.objectLike({ IndexName: 'GSI1' }), Match.objectLike({ IndexName: 'GSI2' }),
      ]),
    });
  });

  it('media bucket blocks public access and is reachable only through CloudFront OAC', () => {
    t.hasResourceProperties('AWS::S3::Bucket', {
      PublicAccessBlockConfiguration: {
        BlockPublicAcls: true, BlockPublicPolicy: true, IgnorePublicAcls: true, RestrictPublicBuckets: true,
      },
      CorsConfiguration: {
        CorsRules: [Match.objectLike({
          AllowedMethods: ['POST'],
          AllowedOrigins: ['https://admin.example.net', 'http://localhost:3001'],
        })],
      },
    });
    t.resourceCountIs('AWS::CloudFront::OriginAccessControl', 1);
  });

  it('stack creates no UserPool, no UserPoolIdentityProvider, no UserPoolDomain and no Secrets Manager secret', () => {
    t.resourceCountIs('AWS::Cognito::UserPool', 0);
    t.resourceCountIs('AWS::Cognito::UserPoolIdentityProvider', 0);
    t.resourceCountIs('AWS::Cognito::UserPoolDomain', 0);
    t.resourceCountIs('AWS::SecretsManager::Secret', 0);
    t.resourceCountIs('AWS::SES::EmailIdentity', 0);
  });

  describe('emailSignIn switch', { timeout: 120_000 }, () => { // up to two fresh synths in one test
    const synths = new Map<string, Template>(); // one esbuild-bundled synth per flag value, shared by the tests below
    const withFlag = (v?: string) => synths.get(v ?? '') ?? synths.set(v ?? '', Template.fromStack(new BlogStack(new App({ context: {
      siteUrl: 'https://example.com', adminUrl: 'https://admin.example.net', ...(v ? { emailSignIn: v } : {}),
    } }), 'E', { env }))).get(v ?? '')!;
    const byName = (tt: Template, n: string) =>
      Object.values(tt.findResources('AWS::Cognito::UserPoolClient')).map((c: any) => c.Properties).find((c) => c.ClientName === n);

    it('site client supports COGNITO and Google when emailSignIn=true', () => {
      const c = byName(withFlag('true'), 'blog-site');
      expect(c.SupportedIdentityProviders).toEqual(expect.arrayContaining(['COGNITO', 'Google']));
      expect(c.ExplicitAuthFlows).toEqual(['ALLOW_USER_AUTH']); // rotation is on: ALLOW_REFRESH_TOKEN_AUTH is refused by Cognito
    });

    it('site client stays Google-only by default', () => {
      expect(byName(withFlag(), 'blog-site').SupportedIdentityProviders).toEqual(['Google']);
      expect(byName(withFlag('false'), 'blog-site').SupportedIdentityProviders).toEqual(['Google']);
      for (const n of ['blog-site', 'blog-admin']) expect(byName(withFlag(), n).ExplicitAuthFlows).toBeUndefined();
    });

    it('admin client stays Google-only even with emailSignIn=true', () => {
      expect(byName(withFlag('true'), 'blog-admin').SupportedIdentityProviders).toEqual(['Google']);
    });
  });

  it('admin group is created on the imported pool', () => {
    t.hasResourceProperties('AWS::Cognito::UserPoolGroup', { GroupName: 'admin', UserPoolId: 'us-east-1_PDZIZtYgE' });
  });

  it('site client: code flow, GenerateSecret false, Google only, callbacks include https://example.com/account/ and http://localhost:3000/account/', () => {
    t.hasResourceProperties('AWS::Cognito::UserPoolClient', {
      AllowedOAuthFlows: ['code'],
      AllowedOAuthFlowsUserPoolClient: true,
      AllowedOAuthScopes: Match.arrayEquals(['openid', 'email', 'profile']),
      GenerateSecret: false,
      SupportedIdentityProviders: ['Google'],
      CallbackURLs: Match.arrayWith(['https://example.com/account/', 'http://localhost:3000/account/']),
      RefreshTokenRotation: Match.objectLike({ Feature: 'ENABLED' }),
    });
  });

  it("admin client callbacks exactly ['https://admin.example.net/', 'http://localhost:3001/'], Google only", () => {
    t.hasResourceProperties('AWS::Cognito::UserPoolClient', {
      CallbackURLs: ['https://admin.example.net/', 'http://localhost:3001/'],
      LogoutURLs: ['https://admin.example.net/', 'http://localhost:3001/'],
      SupportedIdentityProviders: ['Google'],
      GenerateSecret: false,
    });
  });

  it('one ManagedLoginBranding per client', () => {
    t.resourceCountIs('AWS::Cognito::ManagedLoginBranding', 2);
    t.hasResourceProperties('AWS::Cognito::ManagedLoginBranding', { UseCognitoProvidedValues: false });
  });

  it('admin API CORS allows if-match and exposes etag', () => {
    const cors = apiByName('blog-admin-api').CorsConfiguration;
    expect(cors.AllowOrigins).toEqual(['https://admin.example.net', 'http://localhost:3001']);
    expect(cors.AllowHeaders).toEqual(expect.arrayContaining(['if-match', 'authorization', 'content-type']));
    expect(cors.ExposeHeaders).toEqual(['etag']);
  });

  it('admin URL never reaches the portfolio API', () => {
    const cors = apiByName('blog-api').CorsConfiguration;
    expect(cors.AllowOrigins).toEqual(['https://example.com', 'http://localhost:3000']);
    expect(JSON.stringify(cors)).not.toContain('admin.example.net');
  });

  it('each authorizer accepts only its own client', () => {
    // Authorizers are only materialised once a route uses them (later tasks add the real Lambdas).
    const stack = new BlogStack(new App({ context: { siteUrl: 'https://example.com', adminUrl: 'https://admin.example.net' } }), 'A', { env });
    const fn = new lambda.Function(stack, 'F', { runtime: lambda.Runtime.NODEJS_22_X, handler: 'i.h', code: lambda.Code.fromInline('x') });
    stack.addRoutes(fn, [{ method: HttpMethod.GET, path: '/u', auth: 'user' }, { method: HttpMethod.GET, path: '/p', auth: 'none' }]);
    stack.addAdminRoutes(fn, [{ method: HttpMethod.GET, path: '/admin/x' }]);
    const t = Template.fromStack(stack);
    const auths = Object.values(t.findResources('AWS::ApiGatewayV2::Authorizer')).map((a: any) => a.Properties.JwtConfiguration);
    expect(auths).toHaveLength(2);
    for (const a of auths) {
      expect(a.Audience).toHaveLength(1);
      expect(a.Issuer).toBe('https://cognito-idp.us-east-1.amazonaws.com/us-east-1_PDZIZtYgE');
    }
    expect(auths[0].Audience[0]).not.toEqual(auths[1].Audience[0]);
    expect(clients()).toHaveLength(2);
  });

  it('both stages throttle 10/50', () => {
    t.resourceCountIs('AWS::ApiGatewayV2::Stage', 2);
    for (const s of Object.values(t.findResources('AWS::ApiGatewayV2::Stage')) as any[]) {
      expect(s.Properties.DefaultRouteSettings).toMatchObject({ ThrottlingRateLimit: 10, ThrottlingBurstLimit: 50 });
    }
  });

  it('adminUrl=http://localhost:3001 yields unique origins in bucket and admin API CORS', () => {
    const lt = Template.fromStack(new BlogStack(
      new App({ context: { siteUrl: 'https://example.com', adminUrl: 'http://localhost:3001' } }), 'L', { env }));
    const bucket: any = Object.values(lt.findResources('AWS::S3::Bucket'))[0];
    expect(bucket.Properties.CorsConfiguration.CorsRules[0].AllowedOrigins).toEqual(['http://localhost:3001']);
    const api: any = Object.values(lt.findResources('AWS::ApiGatewayV2::Api')).find((a: any) => a.Properties.Name === 'blog-admin-api');
    expect(api.Properties.CorsConfiguration.AllowOrigins).toEqual(['http://localhost:3001']);
    for (const c of Object.values(lt.findResources('AWS::Cognito::UserPoolClient')) as any[]) {
      expect(new Set(c.Properties.CallbackURLs).size).toBe(c.Properties.CallbackURLs.length);
      expect(new Set(c.Properties.LogoutURLs).size).toBe(c.Properties.LogoutURLs.length);
    }
  });

  it('blog-admin amplify permissions are scoped to the app branch', () => {
    const stmts = Object.values(t.findResources('AWS::IAM::Policy'))
      .flatMap((p: any) => p.Properties.PolicyDocument.Statement)
      .filter((s: any) => [s.Action].flat().some((a: string) => a.startsWith('amplify:')));
    expect(stmts).toHaveLength(1);
    expect([stmts[0].Action].flat().sort()).toEqual(['amplify:ListJobs', 'amplify:StartJob']);
    const branch = 'arn:aws:amplify:us-east-1:123456789012:apps/d2edrxdeaouf1j/branches/main';
    expect([stmts[0].Resource].flat()).toContain(`${branch}/jobs/*`);
    for (const r of [stmts[0].Resource].flat()) expect(r.startsWith(branch)).toBe(true);
  });

  it('blog-admin function: node22 arm64 256 MB, env TABLE_NAME, APP_ID, BRANCH=main, MEDIA_HOST', () => {
    t.hasResourceProperties('AWS::Lambda::Function', {
      Runtime: 'nodejs22.x', Architectures: ['arm64'], MemorySize: 256,
      Environment: { Variables: {
        TABLE_NAME: Match.anyValue(), APP_ID: 'd2edrxdeaouf1j', BRANCH: 'main',
        MEDIA_HOST: { 'Fn::GetAtt': [Match.stringLikeRegexp('MediaCdn'), 'DomainName'] },
      } },
    });
  });

  it('every /admin route is on blog-admin-api with the admin authorizer, and the portfolio API has no /admin route', () => {
    const idOf = (name: string) => Object.entries(apis()).find(([, a]) => a.Properties.Name === name)![0];
    const admin = idOf('blog-admin-api'), site = idOf('blog-api');
    const auth = Object.entries(t.findResources('AWS::ApiGatewayV2::Authorizer'))
      .find(([, a]: any) => a.Properties.ApiId.Ref === admin)![0];
    const routes = Object.values(t.findResources('AWS::ApiGatewayV2::Route')).map((r: any) => r.Properties);
    for (const key of ADMIN_ROUTES) {
      const r = routes.find((x) => x.RouteKey === key && x.ApiId.Ref === admin);
      expect(r, key).toBeDefined();
      expect(r.AuthorizationType).toBe('JWT');
      expect(r.AuthorizerId.Ref).toBe(auth);
    }
    expect(routes.filter((x) => x.ApiId.Ref === admin).every((x) => x.AuthorizationType === 'JWT')).toBe(true);
    expect(routes.filter((x) => x.ApiId.Ref === site).some((x) => x.RouteKey.includes('/admin'))).toBe(false);
  });

  it('autosave route throttles 5 rps on the admin stage', () => {
    const [id, stage] = Object.entries(t.findResources('AWS::ApiGatewayV2::Stage'))
      .find(([, s]: any) => s.Properties.RouteSettings?.['PUT /admin/articles/{id}'])! as [string, any];
    expect(stage.Properties.RouteSettings['PUT /admin/articles/{id}']).toMatchObject({ ThrottlingRateLimit: 5 });
    expect(stage.DependsOn?.length).toBeGreaterThan(0);
    expect(id).toBeTruthy();
  });

  it('blog-admin can PutObject on articles/* only, nothing else on the bucket', () => {
    const stmts = Object.values(t.findResources('AWS::IAM::Policy')).flatMap((p: any) => p.Properties.PolicyDocument.Statement)
      .filter((st: any) => [st.Action].flat().some((a: string) => a.startsWith('s3:')));
    const put = stmts.filter((st: any) => [st.Action].flat().includes('s3:PutObject'));
    expect(put).toHaveLength(1);
    expect(put[0].Action).toBe('s3:PutObject');
    expect(JSON.stringify(put[0].Resource)).toContain('/articles/*');
  });

  it('blog-public serves GET /blog/export and /blog/articles/{slug}/stats on blog-api without auth, export at 1 rps', () => {
    const site = Object.entries(apis()).find(([, a]) => a.Properties.Name === 'blog-api')![0];
    const routes = Object.values(t.findResources('AWS::ApiGatewayV2::Route')).map((r: any) => r.Properties)
      .filter((r) => r.ApiId.Ref === site);
    for (const key of ['GET /blog/export', 'GET /blog/articles/{slug}/stats']) {
      const r = routes.find((x) => x.RouteKey === key);
      expect(r, key).toBeDefined();
      expect(r.AuthorizationType ?? 'NONE').toBe('NONE');
    }
    const stage: any = Object.values(t.findResources('AWS::ApiGatewayV2::Stage')).find((s: any) => s.Properties.ApiId.Ref === site);
    expect(stage.Properties.RouteSettings['GET /blog/export']).toMatchObject({ ThrottlingRateLimit: 1 });
  });

  it('blog-public reads the table; writes only VIEW#/READER# puts and ART# updates; reads one SSM parameter', () => {
    const fn = Object.entries(t.findResources('AWS::Lambda::Function'))
      .find(([id]) => id.startsWith('BlogPublicFn'))!;
    const role = fn[1].Properties.Role['Fn::GetAtt'][0];
    const stmts = Object.values(t.findResources('AWS::IAM::Policy'))
      .filter((p: any) => p.Properties.Roles.some((r: any) => r.Ref === role))
      .flatMap((p: any) => p.Properties.PolicyDocument.Statement) as any[];
    const readOnly = /^dynamodb:(BatchGetItem|GetItem|Query|Scan|ConditionCheckItem|DescribeTable|GetRecords|GetShardIterator)$/;
    const leading = (a: string) => stmts.filter((s) => [s.Action].flat().includes(a)).map((s) => s.Condition);
    expect(leading('dynamodb:PutItem')).toEqual([{ 'ForAllValues:StringLike': { 'dynamodb:LeadingKeys': ['VIEW#*', 'READER#*'] } }]);
    expect(leading('dynamodb:UpdateItem')).toEqual([{ 'ForAllValues:StringLike': { 'dynamodb:LeadingKeys': ['ART#*', 'RL#*'] } }]);
    const ssm = stmts.filter((s) => [s.Action].flat().some((a: string) => a.startsWith('ssm:')));
    expect(ssm).toHaveLength(1);
    expect(ssm[0].Action).toBe('ssm:GetParameter');
    expect(JSON.stringify(ssm[0].Resource)).toMatch(/:parameter\/blog\/visitor-salt"/);
    for (const a of stmts.flatMap((s) => [s.Action].flat()).filter((a) => !/^(dynamodb:(PutItem|UpdateItem)|ssm:GetParameter)$/.test(a))) {
      expect(a).toMatch(readOnly);
    }
  });

  it('the view route is public and throttled at 5 rps / burst 10, next to the export setting', () => {
    const site = Object.entries(apis()).find(([, a]) => a.Properties.Name === 'blog-api')![0];
    const routes = Object.values(t.findResources('AWS::ApiGatewayV2::Route')).map((r: any) => r.Properties).filter((r) => r.ApiId.Ref === site);
    for (const key of ['POST /blog/articles/{id}/view', 'GET /blog/stats']) {
      expect(routes.find((x) => x.RouteKey === key), key).toBeDefined();
    }
    const stage: any = Object.values(t.findResources('AWS::ApiGatewayV2::Stage')).find((s: any) => s.Properties.ApiId.Ref === site);
    expect(stage.Properties.RouteSettings['POST /blog/articles/{id}/view']).toEqual({ ThrottlingRateLimit: 5, ThrottlingBurstLimit: 10 });
    expect(stage.Properties.RouteSettings['GET /blog/export']).toMatchObject({ ThrottlingRateLimit: 1 });
  });

  it('the media CDN sends the security headers policy (nosniff)', () => {
    // AWS-managed SecurityHeadersPolicy (adds X-Content-Type-Options: nosniff); referenced by id, no resource in the stack.
    t.hasResourceProperties('AWS::CloudFront::Distribution', {
      DistributionConfig: { DefaultCacheBehavior: { ResponseHeadersPolicyId: '67f7725c-6f97-4210-82d7-5512b31e9d03' } },
    });
  });

  it('alarms (design §10): Errors >= 1 in 5 min on both blog Lambdas, 5xx >= 1 in 5 min on both APIs, to OpsAlerts', () => {
    const alarms = Object.values(t.findResources('AWS::CloudWatch::Alarm')).map((a: any) => a.Properties);
    expect(alarms).toHaveLength(6);
    const ref = (prefix: string) => (v: any) => JSON.stringify(v).includes(prefix);
    const lambdas = Object.keys(t.findResources('AWS::Lambda::Function'));
    const apiIds = Object.keys(apis());
    const watched = alarms.map((a) => {
      expect(a).toMatchObject({
        Period: 300, EvaluationPeriods: 1, Threshold: 1, ComparisonOperator: 'GreaterThanOrEqualToThreshold',
        TreatMissingData: 'notBreaching', AlarmActions: [{ 'Fn::ImportValue': 'OpsAlertsArn' }],
      });
      return `${a.Namespace} ${a.MetricName} ${[...lambdas, ...apiIds].find((id) => ref(id)(a.Dimensions))}`;
    });
    expect(watched.sort()).toEqual([
      `AWS/ApiGateway 5xx ${apiIds.find((id) => id.startsWith('BlogAdminApi'))}`,
      `AWS/ApiGateway 5xx ${apiIds.find((id) => id.startsWith('BlogApi'))}`,
      `AWS/Lambda Errors ${lambdas.find((id) => id.startsWith('BlogAdminFn'))}`,
      `AWS/Lambda Errors ${lambdas.find((id) => id.startsWith('BlogPublicFn'))}`,
      `AWS/Lambda Errors ${lambdas.find((id) => id.startsWith('BlogUserFn'))}`,
      `AWS/Lambda Errors ${lambdas.find((id) => id.startsWith('BlogPreSignUpFn'))}`,
    ].sort());
  });

  const stmtsOf = (prefix: string) => {
    const fn = Object.entries(t.findResources('AWS::Lambda::Function')).find(([id]) => id.startsWith(prefix))!;
    const role = fn[1].Properties.Role['Fn::GetAtt'][0];
    return Object.values(t.findResources('AWS::IAM::Policy'))
      .filter((p: any) => p.Properties.Roles.some((r: any) => r.Ref === role))
      .flatMap((p: any) => p.Properties.PolicyDocument.Statement) as any[];
  };
  const POOL_ARN = { 'Fn::Join': ['', ['arn:', { Ref: 'AWS::Partition' }, ':cognito-idp:us-east-1:123456789012:userpool/us-east-1_PDZIZtYgE']] };
  const readOnly = /^dynamodb:(BatchGetItem|GetItem|Query|Scan|ConditionCheckItem|DescribeTable|GetRecords|GetShardIterator)$/;

  it('blog-user serves GET/PUT/DELETE /me with the site authorizer; GET /users/{sub} is public on blog-public', () => {
    const site = Object.entries(apis()).find(([, a]) => a.Properties.Name === 'blog-api')![0];
    const routes = Object.values(t.findResources('AWS::ApiGatewayV2::Route')).map((r: any) => r.Properties).filter((r) => r.ApiId.Ref === site);
    for (const key of ['GET /me', 'PUT /me', 'DELETE /me']) expect(routes.find((x) => x.RouteKey === key)?.AuthorizationType, key).toBe('JWT');
    expect(routes.find((x) => x.RouteKey === 'GET /users/{sub}')?.AuthorizationType ?? 'NONE').toBe('NONE');
    t.hasResourceProperties('AWS::Lambda::Function', { Environment: { Variables: { TABLE_NAME: Match.anyValue(), USER_POOL_ID: 'us-east-1_PDZIZtYgE' } } });
  });

  it('likes: PUT/DELETE/GET …/like on blog-user with the site authorizer; GET …/likes is public on blog-public', () => {
    const site = Object.entries(apis()).find(([, a]) => a.Properties.Name === 'blog-api')![0];
    const routes = Object.values(t.findResources('AWS::ApiGatewayV2::Route')).map((r: any) => r.Properties).filter((r) => r.ApiId.Ref === site);
    const target = (key: string) => JSON.stringify(routes.find((x) => x.RouteKey === key)?.Target);
    for (const key of ['PUT /blog/articles/{id}/like', 'DELETE /blog/articles/{id}/like', 'GET /blog/articles/{id}/like']) {
      expect(routes.find((x) => x.RouteKey === key)?.AuthorizationType, key).toBe('JWT');
      expect(target(key)).toBe(target('GET /me'));
    }
    expect(routes.find((x) => x.RouteKey === 'GET /blog/articles/{id}/likes')?.AuthorizationType ?? 'NONE').toBe('NONE');
    expect(target('GET /blog/articles/{id}/likes')).toBe(target('GET /users/{sub}'));
  });

  it('blog-user (R7-11, R7-2): reads the table, writes only USER#/ART#/RL# items, AdminGetUser/AdminDeleteUser on the pool', () => {
    const stmts = stmtsOf('BlogUserFn');
    const writes = stmts.filter((s) => [s.Action].flat().some((a: string) => /^dynamodb:(PutItem|UpdateItem|DeleteItem)$/.test(a)));
    expect(writes).toHaveLength(1);
    expect([writes[0].Action].flat().sort()).toEqual(['dynamodb:DeleteItem', 'dynamodb:PutItem', 'dynamodb:UpdateItem']);
    expect(writes[0].Condition).toEqual({ 'ForAllValues:StringLike': { 'dynamodb:LeadingKeys': ['USER#*', 'ART#*', 'RL#*'] } });
    const idp = stmts.filter((s) => [s.Action].flat().some((a: string) => a.startsWith('cognito-idp:')));
    expect(idp).toEqual([expect.objectContaining({ Action: ['cognito-idp:AdminGetUser', 'cognito-idp:AdminDeleteUser'], Resource: POOL_ARN })]);
    const publish = stmts.filter((s) => [s.Action].flat().includes('sns:Publish'));
    expect(publish).toEqual([expect.objectContaining({ Action: 'sns:Publish', Resource: { Ref: expect.stringMatching(/^AuthorAlerts/) } })]);
    for (const a of stmts.flatMap((s) => [s.Action].flat()).filter((a) => !/^(dynamodb:(PutItem|UpdateItem|DeleteItem)|cognito-idp:Admin(Get|Delete)User|sns:Publish)$/.test(a))) {
      expect(a).toMatch(readOnly);
    }
  });

  it('comments: POST on blog-user, PATCH/DELETE /comments/{articleId}/{commentId} on blog-user, GET list public; writes 2 rps / burst 5', () => {
    const site = Object.entries(apis()).find(([, a]) => a.Properties.Name === 'blog-api')![0];
    const routes = Object.values(t.findResources('AWS::ApiGatewayV2::Route')).map((r: any) => r.Properties).filter((r) => r.ApiId.Ref === site);
    const target = (key: string) => JSON.stringify(routes.find((x) => x.RouteKey === key)?.Target);
    const writes = ['POST /blog/articles/{id}/comments', 'PATCH /comments/{articleId}/{commentId}', 'DELETE /comments/{articleId}/{commentId}'];
    for (const key of writes) {
      expect(routes.find((x) => x.RouteKey === key)?.AuthorizationType, key).toBe('JWT');
      expect(target(key)).toBe(target('GET /me'));
    }
    expect(routes.find((x) => x.RouteKey === 'GET /blog/articles/{id}/comments')?.AuthorizationType ?? 'NONE').toBe('NONE');
    expect(target('GET /blog/articles/{id}/comments')).toBe(target('GET /users/{sub}'));
    const [stageId, stage] = Object.entries(t.findResources('AWS::ApiGatewayV2::Stage')).find(([, s]: any) => s.Properties.ApiId.Ref === site)! as [string, any];
    for (const key of writes) expect(stage.Properties.RouteSettings[key], key).toEqual({ ThrottlingRateLimit: 2, ThrottlingBurstLimit: 5 });
    expect(stage.Properties.RouteSettings['POST /blog/articles/{id}/view']).toEqual({ ThrottlingRateLimit: 5, ThrottlingBurstLimit: 10 });
    // a stage's RouteSettings may only name routes that already exist
    const routeIds = Object.entries(t.findResources('AWS::ApiGatewayV2::Route'))
      .filter(([, r]: any) => writes.includes(r.Properties.RouteKey)).map(([id]) => id);
    expect(t.toJSON().Resources[stageId].DependsOn).toEqual(expect.arrayContaining(routeIds));
  });

  it('author alerts: SNS topic blog-author-alerts with the owner email subscription; blog-user gets its ARN and the site URL', () => {
    t.hasResourceProperties('AWS::SNS::Topic', { TopicName: 'blog-author-alerts' });
    t.hasResourceProperties('AWS::SNS::Subscription', {
      Protocol: 'email', Endpoint: 'josuefotseu02@gmail.com', TopicArn: { Ref: Match.stringLikeRegexp('^AuthorAlerts') },
    });
    t.hasResourceProperties('AWS::Lambda::Function', { Environment: { Variables: {
      USER_POOL_ID: 'us-east-1_PDZIZtYgE', ALERTS_TOPIC_ARN: { Ref: Match.stringLikeRegexp('^AuthorAlerts') }, SITE_URL: 'https://example.com',
    } } });
  });

  it('presignup (R7-1): ListUsers, AdminListGroupsForUser and AdminLinkProviderForUser on the pool only, invocable by Cognito for this pool, ARN output', () => {
    const stmts = stmtsOf('BlogPreSignUpFn');
    expect(stmts.filter((s) => !JSON.stringify(s.Action).includes('logs:'))).toEqual([
      expect.objectContaining({ Action: ['cognito-idp:ListUsers', 'cognito-idp:AdminListGroupsForUser', 'cognito-idp:AdminLinkProviderForUser'], Resource: POOL_ARN }),
    ]);
    t.hasResourceProperties('AWS::Lambda::Permission', {
      Action: 'lambda:InvokeFunction', Principal: 'cognito-idp.amazonaws.com', SourceArn: POOL_ARN,
      FunctionName: { 'Fn::GetAtt': [Match.stringLikeRegexp('^BlogPreSignUpFn'), 'Arn'] },
    });
    t.hasOutput('PreSignUpFnArn', { Value: { 'Fn::GetAtt': [Match.stringLikeRegexp('^BlogPreSignUpFn'), 'Arn'] } });
    // never attached by CloudFormation: UpdateUserPool from a custom resource would reset the pool's other settings
    t.resourceCountIs('Custom::AWS', 0);
  });

  it('adminUrl is required', () => {
    expect(() => new BlogStack(new App({ context: { siteUrl: 'https://example.com' } }), 'X', { env })).toThrow(/adminUrl/);
  });
});
