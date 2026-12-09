import { describe, it, expect } from 'vitest';
import { App } from 'aws-cdk-lib';
import { Template, Match } from 'aws-cdk-lib/assertions';
import { HttpMethod } from 'aws-cdk-lib/aws-apigatewayv2';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import { BlogStack } from '../lib/blog-stack';

const env = { region: 'us-east-1', account: '123456789012' };
const t = Template.fromStack(new BlogStack(
  new App({ context: { siteUrl: 'https://example.com', adminUrl: 'https://admin.example.net' } }), 'B', { env }));

const apis = (): Record<string, any> => t.findResources('AWS::ApiGatewayV2::Api');
const apiByName = (name: string) => Object.values(apis()).find((a) => a.Properties.Name === name)!.Properties;
const clients = () => Object.values(t.findResources('AWS::Cognito::UserPoolClient')).map((c: any) => c.Properties);

describe('BlogStack', () => {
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

  it('adminUrl is required', () => {
    expect(() => new BlogStack(new App({ context: { siteUrl: 'https://example.com' } }), 'X', { env })).toThrow(/adminUrl/);
  });
});
