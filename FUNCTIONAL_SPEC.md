# Canvas Photo Workspace App

## Overview

This app lets users create one or more projects, each with its own draggable canvas workspace. Users can drag and drop photos onto a workspace, arrange them visually by position and order, and then export the arranged images into a directory. Exported images retain their original resolution, while the app may use lower-resolution previews during arrangement for performance.

## Functional Requirements

1. Project Management
   - Users can create multiple workspaces, one workspace per project.
   - Users can view a landing page that lists all existing projects.
   - Users can select, open, rename, and delete projects from the landing page.

2. Drag-and-Drop Workspace
   - Users can drag and drop photos onto a workspace canvas.
   - Users can drag and drop up to 30 images at once in bulk.
   - Dropped photos appear as movable elements on the canvas.
   - Users can reposition each photo anywhere within the workspace.
   - Workspace state is maintained for the current project.

3. Export Behavior
   - After arranging photos, users can export the project.
   - Export generates a directory containing each photo file.
   - Each exported image filename is numbered sequentially, based on its position or order.
   - The exported image files preserve the original image resolution and quality.
   - In-app display resolution may be reduced for dropped images, but export resolution must not drop.

4. Layout-to-File Mapping
   - The app determines export order or numbering from the photo arrangement on the canvas.
   - Export should use the photo position and project arrangement as the source of numbering.

## Non-Functional Requirements

1. Performance
   - The app should remain responsive while arranging multiple images on a workspace.
   - Rendering on the canvas may use downscaled previews to improve responsiveness.
   - Export operations should process original image data without degrading quality.

2. Usability
   - The landing page must clearly show all projects with easy access.
   - Creating a new project should be straightforward from the landing page.
   - Photo drag-and-drop, move, and export controls should be intuitive.

3. Data Integrity
   - Original images must never be overwritten or downsampled during export.
   - Exported directory contents should match the selected project layout.

4. Scalability
   - The app should support many projects and many images per project.
   - Workspace state should scale to handle typical photo arrangement use cases.

5. Reliability
   - The app should handle invalid or unsupported file drops gracefully.
   - Project creation and export should not lose data unexpectedly.

## User Flow

1. Landing Page
   - Open the app and arrive at a landing page listing all projects.
   - Create a new project or open an existing one.

2. Workspace Editing
   - Drop photos onto the selected project workspace.
   - Arrange photos visually on the canvas.
   - Adjust position until satisfied.

3. Export
   - Choose export for the current project.
   - The app writes the arranged photos into a directory.
   - Each photo is numbered and saved at full resolution.

## Acceptance Criteria

- [ ] Landing page shows all projects.
- [ ] New project can be created for a canvas workspace.
- [ ] Photos can be dragged onto and arranged within a workspace.
- [ ] Users can drag and drop up to 30 images in bulk.
- [ ] Export produces a directory with numbered image files.
- [ ] Exported images preserve original resolution.
- [ ] App display may downscale preview images, but saved files remain full quality.

## Notes

- The app distinguishes between display preview quality and export quality.
- Each project is a separate workspace with its own arranged photo set.
- Exported image numbering should be consistent with the arrangement order.
- During development, `npm run dev` starts both Vite and a local thumbnail helper on port 4174.
- HEIC thumbnails use the local helper first, which calls macOS `sips`; unsupported environments fall back to the browser decoder.
