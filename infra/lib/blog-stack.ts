import * as cdk from 'aws-cdk-lib';
import { Construct } from 'constructs';
import * as ddb from 'aws-cdk-lib/aws-dynamodb';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront';
import * as origins from 'aws-cdk-lib/aws-cloudfront-origins';
import * as cognito from 'aws-cdk-lib/aws-cognito';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as apigw from 'aws-cdk-lib/aws-apigatewayv2';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as sns from 'aws-cdk-lib/aws-sns';
import * as subs from 'aws-cdk-lib/aws-sns-subscriptions';
import * as cw from 'aws-cdk-lib/aws-cloudwatch';
import * as cwActions from 'aws-cdk-lib/aws-cloudwatch-actions';
import { NodejsFunction } from 'aws-cdk-lib/aws-lambda-nodejs';
import { HttpJwtAuthorizer } from 'aws-cdk-lib/aws-apigatewayv2-authorizers';
import { HttpLambdaIntegration } from 'aws-cdk-lib/aws-apigatewayv2-integrations';
import { ADMIN_ROUTES } from '../lambda/blog/admin-routes';

// Palette (Cognito colour format: RRGGBBAA, no '#')
const INK = '0b0b0cff', COPPER = 'c8743cff', COPPER_HI = 'e8a06aff', BONE = 'f2ede4ff';

export class BlogStack extends cdk.Stack {
  public readonly table: ddb.Table;
  public readonly api: apigw.HttpApi;
  public readonly adminApi: apigw.HttpApi;
  public readonly authorizer: HttpJwtAuthorizer;
  public readonly adminAuthorizer: HttpJwtAuthorizer;
  public readonly adminClient: cognito.UserPoolClient;
  public readonly mediaBucket: s3.Bucket;
  public readonly mediaCdn: cloudfront.Distribution;
  public readonly userPool: cognito.IUserPool;
  public readonly client: cognito.UserPoolClient;

  constructor(scope: Construct, id: string, props?: cdk.StackProps) {
    super(scope, id, props);
    const ctx = (k: string) => this.node.tryGetContext(k) as string | undefined;
    const siteUrl = ctx('siteUrl');
    if (!siteUrl) throw new Error('pass -c siteUrl=https://...');
    const adminUrl = ctx('adminUrl');
    if (!adminUrl) throw new Error('pass -c adminUrl=<admin site URL> (http://localhost:3001 until the admin app exists)');
    const userPoolId = ctx('userPoolId') ?? 'us-east-1_PDZIZtYgE';
    const amplifyAppId = ctx('amplifyAppId') ?? 'd2edrxdeaouf1j';
    const cognitoDomain = ctx('cognitoDomain') ?? 'us-east-1pdziztyge.auth.us-east-1.amazoncognito.com';
    const uniq = (a: string[]) => [...new Set(a)]; // CloudFormation rejects duplicate items (adminUrl may equal the localhost origin)
    const siteOrigins = uniq([siteUrl, 'http://localhost:3000']);
    const adminOrigins = uniq([adminUrl, 'http://localhost:3001']);

    // Data
    this.table = new ddb.Table(this, 'Blog', {
      partitionKey: { name: 'pk', type: ddb.AttributeType.STRING },
      sortKey: { name: 'sk', type: ddb.AttributeType.STRING },
      billingMode: ddb.BillingMode.PAY_PER_REQUEST,
      pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: true },
      timeToLiveAttribute: 'ttl',
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });
    for (const n of [1, 2]) {
      this.table.addGlobalSecondaryIndex({
        indexName: `GSI${n}`,
        partitionKey: { name: `gsi${n}pk`, type: ddb.AttributeType.STRING },
        sortKey: { name: `gsi${n}sk`, type: ddb.AttributeType.STRING },
      });
    }

    // Media: private bucket, served only through CloudFront (OAC)
    this.mediaBucket = new s3.Bucket(this, 'Media', {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      removalPolicy: cdk.RemovalPolicy.RETAIN,
      cors: [{ allowedMethods: [s3.HttpMethods.POST], allowedOrigins: adminOrigins, allowedHeaders: ['*'], maxAge: 3600 }],
    });
    this.mediaCdn = new cloudfront.Distribution(this, 'MediaCdn', {
      defaultBehavior: {
        origin: origins.S3BucketOrigin.withOriginAccessControl(this.mediaBucket),
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.HTTPS_ONLY,
        cachePolicy: cloudfront.CachePolicy.CACHING_OPTIMIZED,
        responseHeadersPolicy: cloudfront.ResponseHeadersPolicy.SECURITY_HEADERS, // nosniff etc.
      },
    });

    // Cognito: the pool, its Google IdP and its domain were created by the owner in the console.
    this.userPool = cognito.UserPool.fromUserPoolId(this, 'UserPool', userPoolId);
    new cognito.CfnUserPoolGroup(this, 'AdminGroup', { userPoolId, groupName: 'admin', description: 'Blog administrators' });

    // Email one-time-code sign-in (pool already allows EMAIL_OTP via SES; sandbox = verified addresses only).
    // Phase 9 deploys with `-c emailSignIn=true`. Site client only; the admin client stays Google-only (design 16).
    const emailSignIn = ctx('emailSignIn') === 'true';
    const mkClient = (cid: string, name: string, callbackUrls: string[], logoutUrls: string[], email = false) => {
      const c = new cognito.UserPoolClient(this, cid, {
        userPool: this.userPool,
        userPoolClientName: name,
        generateSecret: false,
        oAuth: {
          flows: { authorizationCodeGrant: true },
          scopes: [cognito.OAuthScope.OPENID, cognito.OAuthScope.EMAIL, cognito.OAuthScope.PROFILE],
          callbackUrls, logoutUrls,
        },
        // Google only; the IdP lives outside this stack, referenced by name.
        supportedIdentityProviders: [
          ...(email ? [cognito.UserPoolClientIdentityProvider.COGNITO] : []),
          cognito.UserPoolClientIdentityProvider.custom('Google'),
        ],
        refreshTokenRotationGracePeriod: cdk.Duration.seconds(30),
        preventUserExistenceErrors: true,
      });
      // ALLOW_USER_AUTH only: with refresh-token rotation on, Cognito refuses ALLOW_REFRESH_TOKEN_AUTH (rotation refreshes
      // through its own GetTokensFromRefreshToken path).
      if (email) (c.node.defaultChild as cognito.CfnUserPoolClient).explicitAuthFlows = ['ALLOW_USER_AUTH'];
      // Managed login v2 shows an error page for a client with no branding style.
      // ponytail: minimal settings (dark scheme, page background, primary button); refine in the branding designer.
      const button = { defaults: { backgroundColor: COPPER, textColor: BONE }, hover: { backgroundColor: COPPER_HI, textColor: INK } };
      new cognito.CfnManagedLoginBranding(this, `${cid}Branding`, {
        userPoolId,
        clientId: c.userPoolClientId,
        useCognitoProvidedValues: false,
        settings: {
          categories: { global: { colorSchemeMode: 'DARK' } },
          components: {
            pageBackground: { lightMode: { color: INK }, darkMode: { color: INK } },
            primaryButton: { lightMode: button, darkMode: button },
          },
        },
      });
      return c;
    };
    this.client = mkClient('SiteClient', 'blog-site',
      [`${siteUrl}/account/`, 'http://localhost:3000/account/'], [`${siteUrl}/`, 'http://localhost:3000/'], emailSignIn);
    this.adminClient = mkClient('AdminClient', 'blog-admin',
      adminOrigins.map((o) => `${o}/`), adminOrigins.map((o) => `${o}/`));

    const issuer = `https://cognito-idp.us-east-1.amazonaws.com/${userPoolId}`;
    this.authorizer = new HttpJwtAuthorizer('SiteAuth', issuer, { jwtAudience: [this.client.userPoolClientId] });
    this.adminAuthorizer = new HttpJwtAuthorizer('AdminAuth', issuer, { jwtAudience: [this.adminClient.userPoolClientId] });

    // APIs
    const mkApi = (cid: string, apiName: string, allowOrigins: string[]) => {
      const a = new apigw.HttpApi(this, cid, {
        apiName,
        corsPreflight: {
          allowOrigins,
          allowMethods: [
            apigw.CorsHttpMethod.GET, apigw.CorsHttpMethod.POST, apigw.CorsHttpMethod.PUT,
            apigw.CorsHttpMethod.PATCH, apigw.CorsHttpMethod.DELETE,
          ],
          allowHeaders: ['content-type', 'authorization', 'if-match'],
          exposeHeaders: ['etag'],
          maxAge: cdk.Duration.hours(2),
        },
      });
      (a.defaultStage!.node.defaultChild as apigw.CfnStage).defaultRouteSettings = {
        throttlingRateLimit: 10, throttlingBurstLimit: 50,
      };
      return a;
    };
    this.api = mkApi('BlogApi', 'blog-api', siteOrigins);
    this.adminApi = mkApi('BlogAdminApi', 'blog-admin-api', adminOrigins);

    // blog-admin: articles, drafts, publishing, series, taxonomy
    const adminFn = this.fn('BlogAdmin', 'lambda/blog/admin.ts', {
      TABLE_NAME: this.table.tableName, APP_ID: amplifyAppId, BRANCH: 'main',
      MEDIA_HOST: this.mediaCdn.distributionDomainName, MEDIA_BUCKET: this.mediaBucket.bucketName,
    });
    this.table.grantReadWriteData(adminFn);
    // presigned POST is signed with this role; PutObject on articles/* and nothing else on the bucket
    adminFn.addToRolePolicy(new iam.PolicyStatement({ actions: ['s3:PutObject'], resources: [this.mediaBucket.arnForObjects('articles/*')] }));
    const branchArn = `arn:aws:amplify:us-east-1:${this.account}:apps/${amplifyAppId}/branches/main`;
    adminFn.addToRolePolicy(new iam.PolicyStatement({
      actions: ['amplify:StartJob', 'amplify:ListJobs'],
      resources: [branchArn, `${branchArn}/jobs/*`],
    }));
    const adminRoutes = this.addAdminRoutes(adminFn, ADMIN_ROUTES.map((k) => {
      const [method, path] = k.split(' ');
      return { method: method as apigw.HttpMethod, path };
    }));
    // Autosave route: 5 rps (spec §7). The stage must be created after the route it names.
    const adminStage = this.adminApi.defaultStage!.node.defaultChild as apigw.CfnStage;
    adminStage.routeSettings = { 'PUT /admin/articles/{id}': { ThrottlingRateLimit: 5, ThrottlingBurstLimit: 10 } }; // raw JSON: CloudFormation casing
    for (const r of adminRoutes) adminStage.node.addDependency(r);

    // blog-public: export for the build, public stats, views. Reads the table; writes only through the two statements
    // below (IAM can scope the leading key but not the sort key, so the STATS-only rule lives in the code).
    const publicFn = this.fn('BlogPublic', 'lambda/blog/public.ts', { TABLE_NAME: this.table.tableName });
    this.table.grantReadData(publicFn);
    const leadingKeys = (...p: string[]) => ({ 'ForAllValues:StringLike': { 'dynamodb:LeadingKeys': p } });
    publicFn.addToRolePolicy(new iam.PolicyStatement({
      actions: ['dynamodb:PutItem'], resources: [this.table.tableArn], conditions: leadingKeys('VIEW#*', 'READER#*'),
    }));
    publicFn.addToRolePolicy(new iam.PolicyStatement({ // STATS counters; RL# = the per-IP view limit (ruling R7-10)
      actions: ['dynamodb:UpdateItem'], resources: [this.table.tableArn], conditions: leadingKeys('ART#*', 'RL#*'),
    }));
    // The visitor-hash salt: an SSM SecureString created out of band, read once per cold start.
    publicFn.addToRolePolicy(new iam.PolicyStatement({
      actions: ['ssm:GetParameter'], resources: [`arn:aws:ssm:${this.region}:${this.account}:parameter/blog/visitor-salt`],
    }));
    const publicRoutes = this.addRoutes(publicFn, [
      { method: apigw.HttpMethod.GET, path: '/blog/export', auth: 'none' },
      { method: apigw.HttpMethod.GET, path: '/blog/articles/{slug}/stats', auth: 'none' },
      { method: apigw.HttpMethod.GET, path: '/blog/stats', auth: 'none' },
      { method: apigw.HttpMethod.POST, path: '/blog/articles/{id}/view', auth: 'none' },
      { method: apigw.HttpMethod.GET, path: '/users/{sub}', auth: 'none' },
      { method: apigw.HttpMethod.GET, path: '/blog/articles/{id}/likes', auth: 'none' },
      { method: apigw.HttpMethod.GET, path: '/blog/articles/{id}/comments', auth: 'none' },
    ]);

    // New comments and replies email the owner (design §9 author alerts). The subscription needs one click in its
    // confirmation email after the deploy.
    const alerts = new sns.Topic(this, 'AuthorAlerts', { topicName: 'blog-author-alerts' });
    alerts.addSubscription(new subs.EmailSubscription('josuefotseu02@gmail.com'));

    // blog-user: the caller's profile (/me), likes and comments. Reads the table; writes only USER#/ART#/RL# items (ruling
    // R7-11; a TransactWriteItems is authorised per item action). Reads and deletes the caller's Cognito user (ruling R7-2).
    const userFn = this.fn('BlogUser', 'lambda/blog/user.ts', {
      TABLE_NAME: this.table.tableName, USER_POOL_ID: userPoolId, ALERTS_TOPIC_ARN: alerts.topicArn, SITE_URL: siteUrl,
    });
    alerts.grantPublish(userFn);
    this.table.grantReadData(userFn);
    userFn.addToRolePolicy(new iam.PolicyStatement({
      actions: ['dynamodb:PutItem', 'dynamodb:UpdateItem', 'dynamodb:DeleteItem'], resources: [this.table.tableArn],
      conditions: leadingKeys('USER#*', 'ART#*', 'RL#*'),
    }));
    userFn.addToRolePolicy(new iam.PolicyStatement({
      actions: ['cognito-idp:AdminGetUser', 'cognito-idp:AdminDeleteUser'], resources: [this.userPool.userPoolArn],
    }));
    const userRoutes = this.addRoutes(userFn, [
      ...(['GET', 'PUT', 'DELETE'] as const).flatMap((m) => ['/me', '/blog/articles/{id}/like']
        .map((path) => ({ method: apigw.HttpMethod[m], path, auth: 'user' as const }))),
      { method: apigw.HttpMethod.POST, path: '/blog/articles/{id}/comments', auth: 'user' },
      { method: apigw.HttpMethod.PATCH, path: '/comments/{articleId}/{commentId}', auth: 'user' },
      { method: apigw.HttpMethod.DELETE, path: '/comments/{articleId}/{commentId}', auth: 'user' },
    ]);

    // Route throttles (design §7). The stage must be created after the routes it names.
    const commentWrite = { ThrottlingRateLimit: 2, ThrottlingBurstLimit: 5 };
    const siteStage = this.api.defaultStage!.node.defaultChild as apigw.CfnStage;
    siteStage.routeSettings = {
      'GET /blog/export': { ThrottlingRateLimit: 1, ThrottlingBurstLimit: 2 },
      'POST /blog/articles/{id}/view': { ThrottlingRateLimit: 5, ThrottlingBurstLimit: 10 },
      'POST /blog/articles/{id}/comments': commentWrite,
      'PATCH /comments/{articleId}/{commentId}': commentWrite,
      'DELETE /comments/{articleId}/{commentId}': commentWrite,
    };
    for (const r of [...publicRoutes, ...userRoutes]) siteStage.node.addDependency(r);

    // Pre-sign-up trigger (account linking, ruling R7-1). CDK cannot attach a trigger to an imported pool: the controller
    // sets the pool's LambdaConfig.PreSignUp to PreSignUpFnArn (describe -> merge -> update-user-pool) after the deploy.
    const preSignUpFn = this.fn('BlogPreSignUp', 'lambda/blog/presignup.ts', {});
    preSignUpFn.addToRolePolicy(new iam.PolicyStatement({
      actions: ['cognito-idp:ListUsers', 'cognito-idp:AdminListGroupsForUser', 'cognito-idp:AdminLinkProviderForUser'], resources: [this.userPool.userPoolArn],
    }));
    preSignUpFn.addPermission('CognitoInvoke', {
      principal: new iam.ServicePrincipal('cognito-idp.amazonaws.com'), sourceArn: this.userPool.userPoolArn,
    });

    // Monitoring (design §10): any Lambda error or API 5xx in 5 minutes emails the owner via TalkingDrumStack's topic.
    const alarmAction = new cwActions.SnsAction(sns.Topic.fromTopicArn(this, 'Ops', cdk.Fn.importValue('OpsAlertsArn')));
    const alarms: [string, cw.Metric][] = [
      ['BlogAdminErrors', adminFn.metricErrors({ period: cdk.Duration.minutes(5) })],
      ['BlogPublicErrors', publicFn.metricErrors({ period: cdk.Duration.minutes(5) })],
      ['BlogUserErrors', userFn.metricErrors({ period: cdk.Duration.minutes(5) })],
      ['BlogPreSignUpErrors', preSignUpFn.metricErrors({ period: cdk.Duration.minutes(5) })],
      ['BlogAdminApi5xx', this.adminApi.metricServerError({ period: cdk.Duration.minutes(5) })],
      ['BlogApi5xx', this.api.metricServerError({ period: cdk.Duration.minutes(5) })],
    ];
    for (const [id, metric] of alarms) {
      metric.createAlarm(this, id, {
        threshold: 1, evaluationPeriods: 1,
        comparisonOperator: cw.ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
        treatMissingData: cw.TreatMissingData.NOT_BREACHING,
      }).addAlarmAction(alarmAction);
    }

    new cdk.CfnOutput(this, 'BlogApiUrl', { value: this.api.apiEndpoint });
    new cdk.CfnOutput(this, 'AdminApiUrl', { value: this.adminApi.apiEndpoint });
    new cdk.CfnOutput(this, 'MediaCdnDomain', { value: this.mediaCdn.distributionDomainName });
    new cdk.CfnOutput(this, 'MediaBucketName', { value: this.mediaBucket.bucketName });
    new cdk.CfnOutput(this, 'UserPoolId', { value: userPoolId });
    new cdk.CfnOutput(this, 'UserPoolClientId', { value: this.client.userPoolClientId });
    new cdk.CfnOutput(this, 'AdminClientId', { value: this.adminClient.userPoolClientId });
    new cdk.CfnOutput(this, 'CognitoDomain', { value: cognitoDomain });
    new cdk.CfnOutput(this, 'PreSignUpFnArn', { value: preSignUpFn.functionArn });
  }

  /** Portfolio API routes; auth 'user' requires a site-client JWT. */
  addRoutes(fn: lambda.IFunction, routes: { method: apigw.HttpMethod; path: string; auth: 'none' | 'user' }[]): apigw.HttpRoute[] {
    const integration = new HttpLambdaIntegration(`Int${this.node.children.length}`, fn);
    return routes.flatMap((r) => this.api.addRoutes({
      path: r.path, methods: [r.method], integration,
      authorizer: r.auth === 'user' ? this.authorizer : undefined,
    }));
  }

  /** Admin API routes; always require an admin-client JWT (the Lambda still checks the admin group). */
  addAdminRoutes(fn: lambda.IFunction, routes: { method: apigw.HttpMethod; path: string }[]): apigw.HttpRoute[] {
    const integration = new HttpLambdaIntegration(`Int${this.node.children.length}`, fn);
    return routes.flatMap((r) =>
      this.adminApi.addRoutes({ path: r.path, methods: [r.method], integration, authorizer: this.adminAuthorizer }));
  }

  /** Blog Lambda: Node 22, arm64, 256 MB, 14-day logs, esbuild. */
  private fn(id: string, entry: string, environment: Record<string, string>): NodejsFunction {
    return new NodejsFunction(this, `${id}Fn`, {
      entry,
      runtime: lambda.Runtime.NODEJS_22_X,
      architecture: lambda.Architecture.ARM_64,
      memorySize: 256,
      timeout: cdk.Duration.seconds(10),
      logGroup: new logs.LogGroup(this, `${id}Logs`, {
        retention: logs.RetentionDays.TWO_WEEKS,
        removalPolicy: cdk.RemovalPolicy.DESTROY,
      }),
      environment,
      bundling: { forceDockerBundling: false },
    });
  }
}
