SITE_URL=https://main.d2edrxdeaouf1j.amplifyapp.com
AMPLIFY_APP_ID=d2edrxdeaouf1j
API_URL=https://wr3ti5s9xj.execute-api.us-east-1.amazonaws.com
QUEUE_URL=<stack output QueueUrl>

# Blog module (Phase 5, BlogStack, us-east-1)
BLOG_API_URL=https://iud6crngph.execute-api.us-east-1.amazonaws.com
MEDIA_CDN=d36mqon28jnbvw.cloudfront.net
MEDIA_BUCKET=blogstack-mediaa721a567-mfasrozt5w2x
USER_POOL_ID=us-east-1_PDZIZtYgE  (created by the owner in the console; BlogStack imports it — pool, domain and Google IdP are managed outside CDK)
COGNITO_DOMAIN=us-east-1pdziztyge.auth.us-east-1.amazoncognito.com
Email sign-in: built; switched on in Phase 9 by deploying BlogStack with -c emailSignIn=true (pool already allows EMAIL_OTP via SES)
COGNITO_CLIENT_ID=79opk10a0m0vltuo082bp9jggp  (portfolio site client, created by BlogStack, no secret, PKCE)
VAPID_PUBLIC_KEY=<Phase 8>
ADMIN: not recorded here
