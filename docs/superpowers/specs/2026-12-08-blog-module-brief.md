# Blog & Articles Module – Complete Functional and Technical Requirements

> Owner's brief, pasted 7 Dec 2026, kept verbatim as the requirements source for `2026-12-08-blog-module-design.md`.

## 1. Project Overview

I want to integrate a fully functional Blog section into my existing personal portfolio website.

The blog should serve as a personal publishing platform where I can publish technical articles, tutorials, short posts, development experiences, insights, learning resources, and other written content.

It should be an interactive publishing platform inspired by DEV Community (dev.to), LinkedIn, X (Twitter), and AWS Skill Builder.

Visitors should be able to discover articles, read publications, interact with other readers, like and comment on articles, share publications, and subscribe to receive notifications whenever new content is published.

I also want a dedicated administrative interface that allows me to manage articles and subscribers without having to modify the website's source code whenever I want to publish something.

The implementation must integrate with my existing portfolio architecture, design system, authentication infrastructure, and backend services rather than creating an entirely separate application.

## 2. Public Blog Interface

### 2.1 Blog Homepage

Display all published articles in an organized, visually appealing, and easy-to-navigate layout.

Each article card should display:

- Article title.
- Short description or introduction.
- Publication date.
- Article category.
- Relevant tags.
- Featured image or thumbnail, where available.
- Number of impressions/views.
- Number of likes.
- Number of comments.

Visitors should be able to click an article to access its dedicated reading page.

The interface must be responsive across desktop, tablet, and mobile devices.

### 2.2 Search Functionality

Include a search bar that allows visitors to search for published articles using:

- Article titles.
- Keywords.
- Tags.
- Relevant content.

Search results should update appropriately based on the search query.

### 2.3 Category Filters

Include category filters that allow visitors to discover content based on their interests.

Initial categories may include:

- Cloud Computing
- DevOps
- Networking
- Artificial Intelligence (AI)
- Containers
- Cybersecurity
- Software Development

Categories should be manageable from the admin dashboard.

Visitors should be able to select a category and view only articles belonging to it.

Search and category filters should work together.

## 3. Individual Article Page

Every published article should have its own dedicated reading page.

The reading experience should be clean, professional, and optimized for readability, taking inspiration from DEV Community and AWS Skill Builder.

### 3.1 Article Information

Display:

- Article title.
- Article description.
- Author information.
- Publication date.
- Last updated date, where applicable.
- Estimated reading time.
- Categories and tags.
- Article impressions/views.
- Number of likes.
- Number of comments.

### 3.2 Article Engagement

Visitors should be able to:

- Like an article.
- View the total number of likes.
- See the people who liked an article.
- Read comments posted by other visitors.
- Add comments.
- Reply to existing comments.
- View the total number of comments.
- Share articles.

Sharing should support copying the article URL and sharing through supported social media platforms and messaging applications.

### 3.3 Article Impressions

Each article should have a visible impressions/views counter.

Distinguish between total views and unique readers where technically possible.

Avoid artificially increasing views through repeated automatic requests or refreshes from the same visitor.

### 3.4 Article Navigation

Visitors should be able to discover related articles.

For articles belonging to a series, display navigation to previous and next parts of the series.

Also provide recommendations for related publications.

## 4. Article Series Functionality

Implement an article series system inspired by DEV Community.

The objective is to allow me to publish multiple articles that belong to one continuous learning journey, tutorial, or technical series.

For example:

Series name: Building and Deploying Applications on AWS

- Part 1: Introduction to AWS Infrastructure.
- Part 2: Understanding Amazon EC2.
- Part 3: Working with Amazon S3.
- Part 4: Deploying an Application on AWS.

### 4.1 Series Creation

When creating an article, I should have the option to indicate whether it is:

- A standalone article.
- Part of an existing series.
- The beginning of a new series.

If I select that the article belongs to a series, I should be able to select an existing series or create a new one.

For example, when publishing Part 1, I create a series called "Building and Deploying Applications on AWS".

When publishing Part 2, I simply select that same series.

The system should automatically associate both articles with the same series.

I should not have to manually create separate series pages or manually link every article together.

### 4.2 Series Display

When someone opens an article that belongs to a series, display a clear indication that the article is part of a larger series.

For example:

"This article is part of the Building and Deploying Applications on AWS series."

Readers should be able to:

- View all articles belonging to that series.
- See which part they are currently reading.
- Navigate to the previous article.
- Navigate to the next article.
- Access the complete series from a dedicated series overview.

When a new article is added to an existing series, it should automatically appear in that series.

The series should have a consistent ordering mechanism so that articles appear in the correct sequence, regardless of their publication dates.

## 5. Article Editor – Administrative Dashboard

This is one of the most important functionalities of the blog.

I want a dedicated Manage Blog section inside my existing admin dashboard.

The purpose is to allow me to create, edit, preview, publish, unpublish, and manage articles directly from the dashboard.

I should never have to modify the website's source code to publish a new article.

The publishing experience should take inspiration from DEV Community's article editor.

Before implementation, research DEV Community's current article publishing experience, particularly its editor, Markdown support, image uploads, article previews, tags, and series functionality.

Use it as a functional reference while maintaining my portfolio's existing visual identity.

### 5.1 Article Creation Interface

When I click "Create New Article", open an article editor containing:

**A. Article Title**

A text input where I enter the article title.

**B. Article Description**

A short description or summary of the article, with a maximum length of 150 words.

This description should be used on article preview cards, search results, and relevant metadata.

**C. Article Body/Content Editor**

Provide a Markdown-compatible editor with two complementary writing methods.

**Method 1: Direct Markdown Writing**

I should be able to type Markdown syntax directly into the editor.

**Method 2: Visual Formatting Toolbar**

Provide a formatting toolbar with buttons for:

- Headings (H1, H2, H3, etc.).
- Bold.
- Italics.
- Strikethrough.
- Highlighting where supported.
- Ordered lists.
- Unordered lists.
- Blockquotes.
- Hyperlinks.
- Inline code.
- Code blocks with syntax highlighting.
- Tables.
- Images.
- Horizontal dividers.

Both methods must work together. For example, I should be able to type Markdown directly, select some text, apply bold using the toolbar, and continue writing Markdown.

The editor should correctly interpret Markdown syntax.

For example:

`**Amazon Web Services**`

Should render as bold text in the preview rather than displaying the Markdown symbols.

Headings, hyperlinks, code blocks, lists, tables, images, and other Markdown elements must render correctly.

### 5.2 Live Preview

Provide a live preview functionality so that I can see how the article will appear on the public website before publishing.

I should be able to switch between writing/editing mode and preview mode.

The final published article should render consistently with the preview.

The preview should reflect:

- Text formatting.
- Headings.
- Links.
- Images.
- Code blocks.
- Syntax highlighting.
- Tables.
- Lists.
- Blockquotes.

### 5.3 Markdown File Upload (.md)

In addition to writing articles directly in the editor, provide another way to create articles by uploading an existing Markdown file.

I should be able to select and upload a `.md` file from my computer.

The system should automatically process the Markdown file and extract:

- Article title.
- Article description, where available.
- Article body.
- Headings and formatting.
- Links.
- Code blocks.
- Lists.
- Tables.
- Images and image references.
- Other supported Markdown elements.

If the file contains structured front matter, use the available metadata to populate the corresponding fields.

If the file does not contain a description, allow me to enter one manually.

The extracted content should populate the appropriate editor fields:

- Extracted title goes into the title field.
- Extracted description goes into the description field.
- Remaining article content goes into the body editor.

All formatting should be preserved as much as possible.

Uploading a Markdown file must not automatically publish the article.

It should only populate the editor, allowing me to review, modify, add tags, associate a series, preview, and publish when ready.

This functionality should preferably use a reliable Markdown parser rather than requiring an AI model to interpret the document.

### 5.4 Tags Management

Under the article body editor, provide a tags section.

I should be able to:

- Select existing tags.
- Create new tags.
- Add multiple tags.
- Remove tags before publishing.

### 5.5 Series Selection

After the tags section, provide the series configuration.

I should be able to choose:

- Standalone article.
- Create a new series.
- Add the article to an existing series.

If an existing series is selected, associate the article with it automatically.

### 5.6 Image Upload and AWS S3 Integration

The article editor must support uploading images directly from my computer.

I should be able to insert images at different positions within the article body, just as I can when writing articles on DEV Community.

When I upload an image:

1. The image should be uploaded to my configured AWS S3 bucket.
2. The backend should handle the upload securely.
3. The system should obtain the appropriate image URL.
4. The image reference should be inserted into the article content at the current cursor position.
5. The image should appear in the live preview.
6. The same image should render correctly when the article is published.

The image should appear exactly where I inserted it within the article.

Do not store image files directly inside the database. Store the relevant image reference and metadata instead.

Use secure AWS S3 upload practices, such as backend-authorized uploads or presigned URLs.

Never expose AWS access keys or sensitive credentials in frontend code.

Support image validation, file-size restrictions, and appropriate error handling.

### 5.7 Automatic Draft Saving

The article editor must support automatic draft saving.

I do not want to lose an article because I accidentally close the browser, refresh the page, experience a network interruption, or navigate away.

The editor should automatically save my work as I write.

Requirements:

- Automatically save the title.
- Automatically save the description.
- Automatically save the article body.
- Automatically save selected tags.
- Automatically save series configuration.
- Preserve relevant image references.
- Display a saving indicator.
- Display a successful save confirmation.
- Display an error if saving fails.

Use a sensible debounce interval to avoid sending a request to the backend for every keystroke.

The saved draft should persist in the backend so that I can close the browser, return later, and continue editing.

If there is a temporary network interruption, preserve unsaved changes locally and synchronize them with the backend when connectivity returns.

Handle potential conflicts between locally saved changes and server-side drafts without silently overwriting newer content.

Automatic saving must never automatically publish an article.

Only an explicit publishing action should make an article publicly available.

### 5.8 Article Publishing Controls

Before publishing, I should be able to:

- Preview the complete article.
- Edit the title and description.
- Modify the article body.
- Add or remove tags.
- Configure the article series.
- Upload and insert images.

Provide publishing controls:

- Save as Draft.
- Publish Article.
- Update Published Article.
- Unpublish Article.

The system should distinguish between draft and published articles.

Only published articles should appear publicly on the Blog page.

## 6. User Accounts and Authentication

I want visitors to have the option of creating lightweight accounts on my portfolio website so that they can participate in article engagement.

The registration process should be simple and should not require users to create and remember passwords.

### 6.1 Registration Options

**Option 1: Google Sign-In**

Allow visitors to register or log in using their Google accounts.

Use Amazon Cognito as the authentication infrastructure, integrating Google as an identity provider.

**Option 2: Passwordless Email Authentication**

Allow visitors to register using:

- Full name.
- Email address.

No password should be required.

Use a passwordless authentication mechanism, such as an email verification code or magic link, to verify ownership of the email address.

After successful authentication, users should be able to access their accounts and interact with articles.

### 6.2 Optional Profile Information

Users should be able to provide additional profile information.

These fields should be optional:

- Profession.
- Current position or role.
- Country.
- City.
- Professional headline.

For example:

"Cloud Architect | DevOps Engineer | AWS Community Builder"

Users should be able to edit these details later through their profile settings.

When someone registers through Google, retrieve available basic profile information where permission allows.

Additional information such as professional headline and profession should remain editable.

### 6.3 User Profile Preview

When someone likes or comments on an article, other visitors should be able to identify the person behind the interaction.

When viewing the list of people who liked an article, clicking a user's name or profile picture should display a small profile preview.

The preview should contain:

- Name.
- Profile picture, where available.
- Professional headline.
- Profession or current position.
- Country, where available.

Email addresses must remain private by default. Only display them if the user explicitly chooses to make them public.

The objective is to make article engagement more meaningful by allowing readers to discover other people in the community.

This should not become a job vacancy or recruitment platform. The profile functionality is strictly intended for user identification and community interaction around published content.

## 7. Article Likes and Nested Comments

### 7.1 Likes

Authenticated users should be able to like and unlike articles.

The system should:

- Display the total number of likes.
- Prevent duplicate likes from the same account.
- Allow users to view the list of people who liked an article.
- Display the appropriate user profile preview when someone clicks on a person in the list.

### 7.2 Comments and Nested Replies

Implement a nested/threaded commenting system rather than a simple chronological list.

Authenticated users should be able to:

- Post comments on articles.
- Read comments from other users.
- Reply directly to existing comments.
- Read replies under their respective parent comments.
- View the commenter's profile preview.
- See the total number of comments.

Replies should be visually grouped under their parent comments, making discussions easier to follow.

For example:

Comment 1 – User A

- Reply 1 – User B
- Reply 2 – User C
  - Reply to Reply 2 – User D

The interface should provide a clear Reply action under each comment.

The system should preserve the parent-child relationship between comments.

Support a sensible nesting-depth limit or an appropriate threading design to prevent excessively deep comment structures from becoming difficult to navigate.

Comments should display:

- User name.
- Profile picture, where available.
- Professional headline, where available.
- Comment content.
- Publication date/time.
- Reply action.

The system should also support appropriate comment ownership and moderation controls, including the ability to edit or delete one's own comments and administrative moderation.

## 8. Subscription and Notification System

The public Blog page should have a visible Subscribe button.

Visitors should be able to subscribe to receive notifications whenever new articles, posts, or relevant updates are published.

### 8.1 Subscription Form

Clicking Subscribe should open a form containing:

**Required fields:**

- Full name.
- Email address.

**Optional fields:**

- Country.
- City.
- User status: Student or Working Professional.
- Profession/current position.

When Working Professional is selected, allow the user to specify their job title or profession.

All optional fields should remain optional.

### 8.2 Content Preferences

Allow subscribers to select the categories of articles they want to receive notifications about.

Categories may include:

- Cloud Computing.
- DevOps.
- Networking.
- Artificial Intelligence.
- Containers.
- Cybersecurity.
- Software Development.

Provide two subscription options:

1. Receive notifications for all published content.
2. Receive notifications only for selected categories.

A subscriber interested only in DevOps and Cloud Computing should receive notifications only when relevant articles are published.

### 8.3 Notification Consent

Provide two separate consent options.

**Browser/Web Push Notifications**

Allow subscribers to opt in to browser notifications.

When selected, request notification permission through the browser's native permission system.

Support compatible desktop and mobile browsers.

**Email Notifications**

Allow subscribers to opt in to receiving email notifications whenever new articles or relevant updates are published.

Both options should be independent.

A visitor should be able to receive email notifications without enabling browser notifications, and vice versa.

Provide the ability to unsubscribe and update notification preferences.

Maintain appropriate consent records and respect notification preferences when sending communications.

## 9. Administrative Dashboard – Initial Scope

For the initial implementation, the Blog section of the existing admin dashboard should focus on two primary functionalities.

### 9.1 Manage Blog

This is where I should be able to:

- View all articles.
- Create new articles.
- Import Markdown files.
- Edit existing articles.
- Preview articles.
- Publish articles.
- Save drafts.
- Unpublish articles.
- Manage article tags and categories.
- Manage article series.
- View article engagement statistics.

### 9.2 Manage Subscribers

Provide a separate section where I can view and manage people who have subscribed to blog updates.

I should be able to:

- View all subscribers.
- See their names and email addresses.
- View optional profile information.
- See their selected content categories.
- See their notification preferences.
- Identify their subscription status.
- Manage or remove subscriptions where appropriate.

The admin dashboard should be structured so that additional administrative functionalities can be introduced later.

For now, concentrate on blog management and subscriber management rather than implementing unrelated admin modules.

## 10. Architectural and Technical Requirements

The implementation must follow the existing technology stack and architecture of my portfolio website.

Do not immediately introduce new technologies or services without first understanding what is already available in the project.

### 10.1 Initial Codebase Assessment

Before implementing anything:

1. Inspect the existing portfolio codebase.
2. Understand its frontend and backend architecture.
3. Identify the existing database and data-access patterns.
4. Inspect the current authentication implementation.
5. Identify existing AWS integrations.
6. Understand the existing admin dashboard structure.
7. Identify reusable components and services.
8. Determine the best way to integrate the Blog module without breaking existing functionality.

Do not duplicate existing services or create unnecessary infrastructure.

### 10.2 Recommended Architecture

Use the following architectural recommendations where they fit the existing project:

| Functionality | Recommended approach |
|---|---|
| Authentication | Amazon Cognito |
| Google authentication | Cognito Google identity provider |
| Passwordless login | Cognito-supported passwordless flow |
| Article storage | Existing database |
| Article series | Dedicated series records and article relationships |
| Markdown editor | Markdown-compatible editor with live preview |
| Markdown import | Reliable Markdown parser |
| Image storage | Amazon S3 |
| Image uploads | Backend-authorized uploads or presigned URLs |
| Likes | User ID and article ID relationship |
| Comments | Parent-child comment relationships |
| Email notifications | Suitable email delivery service |
| Browser notifications | Web Push API and service worker |
| Draft saving | Debounced backend persistence with local recovery |

These are architectural recommendations, not instructions to replace working infrastructure that already exists.

### 10.3 Database Design and Relationships

Design the database around the actual relationships between the different entities.

Consider the following logical entities:

**Users**
- User ID.
- Name.
- Email.
- Profile picture.
- Profession.
- Professional headline.
- Country.
- City.
- Authentication provider.
- Profile visibility preferences.

**Articles**
- Article ID.
- Title.
- Description.
- Content.
- Author ID.
- Publication status.
- Published date.
- Last updated date.
- Series ID, where applicable.
- Series position, where applicable.
- Reading time.
- View statistics.

**Categories and Tags**
- Category ID.
- Category name.
- Tag ID.
- Tag name.
- Article-category relationships.
- Article-tag relationships.

**Series**
- Series ID.
- Series name.
- Description, where applicable.
- Associated articles.
- Article ordering.

**Likes**
- Like ID.
- User ID.
- Article ID.
- Creation timestamp.

**Comments**
- Comment ID.
- User ID.
- Article ID.
- Parent comment ID, nullable.
- Comment content.
- Creation timestamp.
- Updated timestamp.

**Subscribers**
- Subscriber ID.
- Name.
- Email.
- Country.
- City.
- Profession.
- User status.
- Subscription preferences.
- Consent records.
- Subscription status.

**Article Images**
- Image ID.
- Article ID.
- S3 object key.
- Image URL or delivery reference.
- Image metadata.

The actual schema should be adapted to the existing database technology.

Important relationship requirements:

- An article may belong to one series or no series.
- A series can contain multiple articles.
- An article can have multiple tags.
- An article can belong to multiple categories if appropriate.
- A user can like multiple articles.
- A user should only be able to like a particular article once.
- An article can have multiple comments.
- A comment can have multiple replies.
- Replies must maintain their parent-comment relationship.
- Subscribers can select multiple categories.
- Notification preferences must be stored independently for email and browser push.

Use appropriate database constraints and indexes to maintain data integrity and performance.

### 10.4 Security and Authorization

Enforce authorization on the backend, not only through frontend interface restrictions.

Requirements:

- Only authorized administrators can create, edit, publish, unpublish, or delete articles.
- Only authorized administrators can manage subscribers.
- Authenticated users can interact with articles according to their permissions.
- Users cannot modify another user's profile or delete another user's comments.
- Prevent duplicate likes.
- Protect subscription information and private user data.
- Validate uploaded files.
- Secure all image upload operations.
- Protect against malicious Markdown and HTML injection.
- Sanitize article content before rendering.
- Protect against common web vulnerabilities, including XSS and unauthorized access.

Never expose sensitive AWS credentials or authentication secrets in the frontend.

### 10.5 Performance and Maintainability

The module should be:

- Responsive.
- Scalable.
- Maintainable.
- Secure.
- Accessible.
- Optimized for search engines.
- Consistent with the existing portfolio design.

Use pagination or an appropriate loading strategy for articles, comments, and subscribers.

Avoid loading the entire article database or every comment at once.

Provide appropriate loading states, empty states, success messages, and error handling.

## 11. Implementation Guidelines

Implement the Blog module in a structured manner.

Do not attempt to build everything at once without first understanding the existing codebase.

Recommended implementation phases:

**Phase 1: Architecture and Database**
- Inspect the existing project.
- Identify reusable infrastructure.
- Design the database relationships.
- Define API endpoints and service boundaries.

**Phase 2: Public Blog Interface**
- Build the Blog homepage.
- Implement article cards.
- Add search and category filters.
- Build individual article pages.
- Implement article series navigation.

**Phase 3: Admin Article Editor**
- Build the Manage Blog interface.
- Implement the Markdown editor and formatting toolbar.
- Implement live preview.
- Add Markdown file import.
- Implement tags and series selection.
- Integrate AWS S3 image uploads.
- Implement automatic draft saving.

**Phase 4: Authentication and Engagement**
- Integrate Cognito authentication.
- Implement Google sign-in.
- Implement passwordless email authentication.
- Build user profiles and profile previews.
- Implement likes.
- Implement nested comments and replies.

**Phase 5: Subscriptions and Notifications**
- Build the subscription form.
- Implement category preferences.
- Implement email notification subscriptions.
- Implement browser push subscriptions.
- Build subscriber management.

**Phase 6: Testing and Deployment**
- Test all functionalities.
- Test authentication and authorization.
- Test article creation and publishing.
- Test Markdown imports.
- Test image uploads.
- Test draft recovery.
- Test nested comments.
- Test subscription preferences.
- Test mobile responsiveness.
- Test performance and security.

## 12. Final Expectations

The final result should provide a seamless publishing and reading experience inspired by DEV Community while maintaining the branding, design consistency, and professional identity of my portfolio website.

The Blog should function as a dynamic content platform rather than a collection of hardcoded pages.

I should be able to manage the entire publishing process through the admin dashboard, while readers should have a smooth experience discovering, reading, discussing, and sharing my content.

Most importantly, implement this as an integrated module within my existing portfolio rather than building an entirely separate platform.

Do not break existing functionality, duplicate existing infrastructure, or introduce unnecessary dependencies.

Prioritize clean architecture, security, maintainability, and a high-quality user experience.
