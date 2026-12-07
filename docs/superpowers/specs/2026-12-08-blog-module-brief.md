# Blog & Articles Module – Functional and Technical Requirements

> Owner's brief, **revised version pasted 8 Dec 2026** (replaces the 7 Dec version), kept verbatim as the requirements source for `2026-12-08-blog-module-design.md`.

## 1. Project Overview

I want to integrate a fully functional Blog section into my existing personal portfolio website.

The blog should serve as a personal publishing platform where I can publish technical articles, tutorials, short posts, development experiences, insights, learning resources, and other written content.

However, this should not be implemented as a conventional static blog. I want an interactive publishing platform inspired by the content experience of platforms such as DEV Community (dev.to), LinkedIn, X (Twitter), and AWS Skill Builder.

Visitors should be able to discover articles, read publications, interact with other readers, like and comment on articles, share publications, and subscribe to receive notifications whenever new content is published.

I also want a dedicated administrative interface that allows me to manage articles and subscribers without having to modify the website's source code whenever I want to publish something.

The implementation should integrate with my existing portfolio architecture, design system, authentication infrastructure, and backend services rather than creating an entirely separate application.

# 2. Public Blog Interface

## 2.1 Blog Homepage

The Blog page should display all published articles in an organized, visually appealing, and easy-to-navigate layout.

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

The interface must be responsive and work properly across desktop, tablet, and mobile devices.

## 2.2 Search Functionality

Include a search bar that allows visitors to search for published articles using:

- Article titles.
- Keywords.
- Tags.
- Relevant content.

Search results should update appropriately based on the search query.

## 2.3 Category Filters

Include category filters that allow visitors to discover content based on their interests.

Initial categories may include:

- Cloud Computing
- DevOps
- Networking
- Artificial Intelligence (AI)
- Containers
- Cybersecurity
- Software Development

The categories should be manageable from the admin dashboard so that I can add, edit, or remove categories in the future.

Visitors should be able to select a category and view only articles belonging to that category.

Search and category filters should also work together.

# 3. Individual Article Page

Every published article should have its own dedicated reading page.

The reading experience should be clean, professional, and optimized for readability, taking inspiration from DEV Community and AWS Skill Builder.

## 3.1 Article Information

Display:

- Article title.
- Article description.
- Author information.
- Publication date.
- Last updated date, where applicable.
- Reading time.
- Categories and tags.
- Article impressions/views.
- Number of likes.
- Number of comments.

## 3.2 Article Engagement

Visitors should be able to:

- Like an article.
- View the total number of likes.
- See the people who liked an article.
- Read comments posted by other visitors.
- Add their own comments.
- View the total number of comments.
- Share articles.

Sharing should support copying the article URL and sharing through supported social media platforms and messaging applications.

## 3.3 Article Impressions

Each article should have a visible impressions/views counter.

The counter should indicate how many times the article has been viewed.

Where technically possible, distinguish between total views and unique readers so that the statistics are meaningful.

## 3.4 Article Navigation

Visitors should be able to discover related articles.

For articles belonging to a series, display navigation to previous and next parts of the series.

Also provide recommendations for related publications.

# 4. Article Series Functionality

I want to implement an article series system inspired by DEV Community.

The objective is to allow me to publish multiple articles that belong to one continuous learning journey, tutorial, or technical series.

For example:

Series name: Building and Deploying Applications on AWS

- Part 1: Introduction to AWS Infrastructure.
- Part 2: Understanding Amazon EC2.
- Part 3: Working with Amazon S3.
- Part 4: Deploying an Application on AWS.

## 4.1 How Series Creation Should Work

When creating an article from the admin dashboard, I should have the option to indicate whether the article is:

- A standalone article.
- Part of an existing series.
- The beginning of a new series.

If I select that the article belongs to a series, I should be able to select an existing series or create a new one by providing its name.

For example, when publishing Part 1, I create a series called "Building and Deploying Applications on AWS".

When publishing Part 2, I simply select that same series.

The system should automatically associate both articles with the same series.

I should not have to manually create separate series pages or manually link every article together.

## 4.2 How Series Should Appear to Readers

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

The series should remain functional regardless of the order in which readers discover individual articles.

# 5. Article Editor – Administrative Dashboard

This is one of the most important functionalities of the blog.

I want a dedicated Manage Blog section inside my existing admin dashboard.

The purpose is to allow me to create, edit, preview, publish, unpublish, and manage articles directly from the dashboard.

I should never have to modify the website's source code to publish a new article.

The publishing experience should take inspiration from the DEV Community article editor.

Before implementation, examine DEV Community's current article publishing experience and understand how its editor, Markdown support, image uploads, article previews, tags, and series functionality work.

Use it as a functional reference, while maintaining the existing visual identity and design system of my portfolio.

## 5.1 Article Creation Interface

When I click "Create New Article", open an article editor containing the following fields:

**A. Article Title**

A text input where I enter the title of the article.

**B. Article Description**

A short description or summary of the article.

This should be a maximum of 150 words.

The description will be used on article preview cards, search results, and relevant metadata.

**C. Article Body/Content Editor**

Provide a rich content editor that supports Markdown.

I should be able to write content directly using Markdown syntax or use available formatting controls.

The editor should support:

- Headings (H1, H2, H3, etc.).
- Bold text.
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

The Markdown editor must correctly interpret Markdown syntax.

For example, if I enter:

`**Amazon Web Services**`

The preview should display Amazon Web Services in bold rather than displaying the Markdown symbols.

Similarly, headings, hyperlinks, code blocks, lists, images, and other Markdown elements should render correctly.

The editor should provide a live preview functionality so that I can see how the article will appear on the public website before publishing.

I should be able to switch between writing/editing mode and preview mode.

The final published article should render consistently with the preview.

## 5.2 Markdown File Upload (.md)

In addition to writing articles directly in the editor, provide another way to create articles by uploading an existing Markdown file.

I should be able to select and upload a `.md` file from my computer.

The system should automatically process the uploaded Markdown file and extract its content into the appropriate editor fields.

The extraction should identify:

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

The system should automatically populate the editor as follows:

- Extracted title goes into the title field.
- Extracted description goes into the description field.
- Remaining article content goes into the body editor.

All formatting should be preserved as much as possible.

Importantly, uploading a Markdown file should not automatically publish the article.

It should only populate the editor, allowing me to review, edit, add tags, associate a series, preview, and publish when ready.

I should also be able to upload a Markdown file, modify its content inside the editor, and then publish it normally.

This functionality should ideally be implemented using a reliable Markdown parser rather than requiring an AI model to interpret the document.

## 5.3 Tags Management

Under the article body editor, provide a tags section.

I should be able to:

- Select existing tags.
- Create new tags.
- Add multiple tags to an article.
- Remove tags before publishing.

Tags should help categorize and improve the discoverability of articles.

## 5.4 Series Selection

After the tags section, provide the series configuration.

I should be able to choose:

- Standalone article.
- Create a new series.
- Add the article to an existing series.

If an existing series is selected, associate the article with it automatically.

## 5.5 Image Upload and AWS S3 Integration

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

For example, if I write an explanation, insert an image, and continue writing, the published article should preserve that exact content order.

Do not store image files directly inside the database. Store the relevant image reference or URL and metadata instead.

Use secure AWS S3 upload practices, such as backend-authorized uploads or presigned URLs.

The S3 bucket should not expose sensitive credentials or AWS access keys to the frontend.

The image upload functionality should support appropriate image validation, file-size restrictions, and error handling.

## 5.6 Article Publishing Controls

Before publishing, I should be able to:

- Preview the complete article.
- Edit the title and description.
- Modify the article body.
- Add or remove tags.
- Configure the article series.
- Upload and insert images.

Provide publishing controls such as:

- Save as Draft.
- Publish Article.
- Update Published Article.
- Unpublish Article.

The system should distinguish between draft and published articles.

Only published articles should appear publicly on the Blog page.

# 6. User Accounts and Authentication

I want visitors to have the option of creating lightweight accounts on my portfolio website so that they can participate in article engagement.

The registration process should be simple and should not require users to create and remember passwords.

## 6.1 Registration Options

Provide two authentication options:

**Option 1: Google Sign-In**

Allow visitors to register or log in using their Google accounts.

Use Amazon Cognito as the authentication infrastructure, integrating Google as an identity provider.

**Option 2: Passwordless Email Authentication**

Allow visitors to register using:

- Full name.
- Email address.

No password should be required.

Use an appropriate passwordless authentication mechanism, such as an email verification code or magic link, to verify ownership of the email address.

After successful authentication, the user should be able to access their account and interact with articles.

## 6.2 Optional Profile Information

Users should be able to provide additional profile information.

These fields should be optional:

- Profession.
- Current position or role.
- Country.
- City.
- Professional headline.

For example, a user might have a headline such as:

"Cloud Architect | DevOps Engineer | AWS Community Builder"

The user should be able to edit these details later through their profile settings.

When someone registers through Google, automatically retrieve the available basic profile information where permission allows.

Additional information such as professional headline and profession should remain editable.

## 6.3 User Profile Preview

When someone likes or comments on an article, other visitors should be able to identify the person behind the interaction.

For example, when viewing the list of people who liked an article, clicking a user's name or profile picture should display a small profile preview.

The preview should contain:

- Name.
- Profile picture, where available.
- Professional headline.
- Profession or current position.
- Country, where available.

The email address should remain private by default and should only be displayed if the user explicitly chooses to make it public.

The objective is to make article engagement more meaningful by allowing readers to discover other people in the community.

This should not become a job vacancy or recruitment platform. The profile functionality is strictly intended for user identification and community interaction around published content.

# 7. Article Likes and Comments

Authenticated users should be able to like and comment on articles.

## 7.1 Likes

Users should be able to like and unlike articles.

The system should:

- Display the total number of likes.
- Prevent duplicate likes from the same account.
- Allow users to view the list of people who liked an article.
- Display the appropriate user profile preview when someone clicks on a person in the list.

## 7.2 Comments

Authenticated users should be able to:

- Post comments on articles.
- Read comments from other users.
- View the commenter's profile preview.
- See the total number of comments.

The commenting experience should be clean and easy to use.

# 8. Subscription and Notification System

The public Blog page should have a visible Subscribe button.

Visitors should be able to subscribe to receive notifications whenever new articles, posts, or relevant updates are published.

## 8.1 Subscription Form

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

## 8.2 Content Preferences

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

## 8.3 Notification Consent

Provide two separate consent options:

**Browser/Web Push Notifications**

Allow subscribers to opt in to browser notifications.

When selected, request notification permission through the browser's native permission system.

Support compatible desktop and mobile browsers.

**Email Notifications**

Allow subscribers to opt in to receiving email notifications whenever new articles or relevant updates are published.

Both options should be independent.

A visitor should be able to receive email notifications without enabling browser notifications, and vice versa.

Provide the ability to unsubscribe and update notification preferences.

# 9. Administrative Dashboard – Initial Scope

For the initial implementation, the Blog section of the existing admin dashboard should focus on two primary functionalities:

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

The admin dashboard should be structured in a way that additional administrative functionalities can be introduced later.

For now, concentrate on the blog management and subscriber management functionalities rather than implementing unrelated admin modules.

# 10. Technical and Implementation Considerations

The implementation should follow the existing technology stack and architecture of my portfolio website.

Where applicable, integrate with:

- Amazon Cognito for authentication.
- Google as a Cognito identity provider.
- Amazon S3 for article image storage.
- The existing backend and database infrastructure.
- A reliable Markdown parsing and rendering solution.
- A suitable email notification service.
- A compatible web push notification implementation.

Important implementation requirements:

1. Do not hardcode articles into the frontend.
2. Articles should be dynamically retrieved from the backend.
3. All article content and metadata should be stored persistently.
4. Draft and published content must be handled separately.
5. Image uploads must use secure AWS practices.
6. Authentication and authorization must be enforced on protected operations.
7. Only authorized administrators should be able to create, edit, publish, or delete articles.
8. Authenticated users should be able to interact with articles according to their permissions.
9. Subscribers' notification preferences and consent must be stored.
10. The implementation should be scalable and maintainable.

Before implementing anything, inspect the existing portfolio codebase, understand its architecture, identify the existing authentication and database infrastructure, and determine how the new Blog module can integrate with the current system without breaking existing functionality.

Avoid duplicating existing services or introducing unnecessary technologies.

The final result should provide a seamless publishing and reading experience inspired by DEV Community while maintaining the branding, design consistency, and professional identity of my portfolio website.
