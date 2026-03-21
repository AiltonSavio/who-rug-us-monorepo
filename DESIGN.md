# Design System: High-End Cyber-Meme Experience

## 1. Overview & Creative North Star

**Creative North Star: "The Degenerate Terminal"**

This design system rejects the "sanitized" corporate look of modern Web3. Instead, it embraces **The Degenerate Terminal**—a high-fidelity, editorial interpretation of early-internet chaos, cyberpunk hacker consoles, and the irreverent culture of crypto-memes.

We move beyond the "standard template" by utilizing intentional asymmetry, glitch-induced layout shifts, and high-contrast typography scales. The goal is to make the user feel like they are inside a sentient black-market trading floor. We replace rigid grids with "data-streams" and "translucent stacks," ensuring every interaction feels like a high-stakes social deduction event.

## 2. Colors

Our palette is a high-octane collision between the void and the neon.

### Palette Strategy

- **Base Surfaces:** We use `surface_dim` (#111417) and `surface_container_lowest` (#0B0E11) to establish the deep "void" of the background.
- **Accents:** `primary_container` (#14f195) provides the "System Healthy" neon green, while `secondary_container` (#ff4b89) provides the "Hostile/Rugged" hot pink. `tertiary_container` (#00e9f8) acts as the electric blue "Data Stream."

### The "No-Line" Rule

Explicitly prohibit 1px solid, opaque borders for sectioning. Boundaries must be defined through background color shifts or tonal transitions.

- **Example:** A `surface_container_low` dashboard section should sit directly on a `surface_dim` background. The change in hex value is the boundary.

### Surface Hierarchy & Nesting

Treat the UI as a series of physical layers—like stacked sheets of tinted obsidian.

- **Level 1 (Foundation):** `surface` (#111417)
- **Level 2 (Panels):** `surface_container_low` (#191c1f)
- **Level 3 (Interactive Elements):** `surface_container_high` (#272a2e)
  Each inner container should step up or down one tier to define its importance without needing a stroke.

### The "Glass & Gradient" Rule

To achieve the "Cyberpunk" signature, use Glassmorphism for floating overlays. Use `surface_variant` at 60% opacity with a `backdrop-filter: blur(12px)`. For main CTAs, apply a linear gradient from `primary_fixed` to `primary_container` to create a "liquid light" effect.

## 3. Typography

The type system creates a friction-filled contrast between the "Glitchy Headline" and the "Clean Terminal."

- **Display & Headlines (`Space Grotesk`):** These are your "screaming" elements. They convey the brand's bold, futuristic energy. Use `display-lg` for game states (e.g., "YOU GOT RUGGED").
- **Glitch Implementation:** For `headline-lg`, designers should apply a CSS `text-shadow` using `secondary` (#ffb1c3) and `tertiary` (#c1f9ff) offsets to mimic chromatic aberration.
- **Body & Titles (`Inter`):** While the headers scream, the body text must be functional. `body-md` is for game logs and player data. It provides the "monospaced" feel within a highly legible sans-serif framework, grounding the chaos of the meme elements.

## 4. Elevation & Depth

We eschew traditional drop shadows for **Tonal Layering** and **Neon Diffusion.**

- **The Layering Principle:** Depth is achieved by stacking `surface-container` tiers. A card using `surface_container_highest` placed on `surface_container_low` creates an immediate, natural lift.
- **Ambient Neon Shadows:** When an element must "float" (like a winner's card), use a diffused shadow colored after the `surface_tint` (#00e38b) or `secondary` (#ffb1c3).
- _Spec:_ `box-shadow: 0 10px 40px -10px rgba(20, 241, 149, 0.25);`
- **The "Ghost Border" Fallback:** If a border is required for accessibility, use the `outline_variant` token at **15% opacity**. Never use 100% opaque borders.
- **Scanline Overlays:** Apply a global fixed-position overlay with a repeating linear gradient (transparent to `on_surface` at 2% opacity) to create a CRT-monitor texture across the entire depth stack.

## 5. Components

### Buttons

- **Primary ("Connect Wallet"):** Roundedness `0px`. High-contrast `primary_container` background. On hover, apply a `primary_fixed` outer glow.
- **Secondary ("Vote Out"):** `0px` border-radius. `outline` color for the text, with a `surface_container_highest` background.
- **Tertiary:** Text-only using `tertiary_fixed_dim`. No background.

### Chips (Player Status)

- Use `surface_container_high` with `label-md` text. For "Suspect" tags, use `on_error_container` text colors. No borders; use `0.5` spacing for internal padding.

### Input Fields

- Dark backgrounds using `surface_container_lowest`. The active state is indicated by a "Ghost Border" of `primary` at 40% opacity and a subtle `0.2rem` bottom-bar glow.

### Cards & Lists (The Social Feed)

- **Forbid Divider Lines.** Use vertical white space (Spacing `8` or `10`) to separate chat messages or player rows.
- **Player Avatars:** Circular `0px` (Square) is forbidden; use the **Roundedness Scale DEFAULT (0px)** for the containers, but avatars themselves are the only circular elements in the system to make them "pop" as organic entities in a digital world.

### Additional Component: "The Rug Progress Bar"

- A custom progress bar using a `secondary_container` (Hot Pink) fill that glitches/flickers as it fills, utilizing the `error` token for the high-intensity states.

## 6. Do's and Don'ts

### Do:

- **Use Asymmetry:** Offset your headers by `1.5` or `2` spacing units to create a "glitch-shifted" layout.
- **Embrace the Meme:** Use modernized Pepe/Doge avatars but treat them with high-end lighting and `backdrop-blur` containers.
- **Tonal Transitions:** Use `surface_container_low` and `high` to guide the eye instead of lines.

### Don't:

- **Don't use Rounded Corners:** Every element in this system uses `0px` radius. Roundness is for "Web2" apps; we are building the "terminal."
- **Don't use Grey Shadows:** Shadows must always be a tinted version of the accent colors or the background depth.
- **Don't Over-Glitch Body Text:** Keep game-critical information (wallet balances, rules) in clean `Inter` without effects. Readability is king in social deduction.
- **Don't use 1px Dividers:** They break the immersion of the "layered glass" aesthetic.
