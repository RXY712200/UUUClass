# Desktop visual direction

The product is a Chinese classroom workbench, not a promotional landing page. Use neutral gray/white surfaces, readable Chinese system typography, thin structural borders and a restrained deep-green primary action. Secondary actions remain outlined; destructive actions use red text. Avoid decorative gradients, exaggerated radii, card nesting, marketing headings and meaningless dashboard metrics. Color is assigned to interaction/state roles rather than used on every control.

Reference reading (2026-11-28):
- Adobe Spectrum grays: https://spectrum.adobe.com/foundations/color/grays — separate neutral background layers, borders and text.
- NN/g Good Visual Design: https://www.nngroup.com/articles/good-visual-design/ — alignment, hierarchy and intentional color.
- IBM Carbon color usage: https://v10.carbondesignsystem.com/guidelines/color/usage/ — distinct primary, secondary and destructive interaction roles.
- BrowserMoon discussion: https://www.browsermoon.com/blog/how-to-stop-ai-generated-ui-looking-generic — generic repeated gradients/cards are design observations, not an objective AI detector.

Implementation uses independently authored CSS and existing controls; no reference-site source, icons or assets were copied. Classroom controls occupy a compact sidebar, roster editing is collapsible, and code/preview occupy the main work area. The user specifically requested Chinese UI, laptop landscape proportions and removal of the HTML-recovery qualifier. Preview and thumbnail ratio is 16:9; default main window is 16:10. Validate actual screenshots rather than inferring quality from these rules.
