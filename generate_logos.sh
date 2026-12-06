#!/bin/bash
# Generates brand logos and stores them as 256x256 WebP (displayed at <=64px in the UI).

brands=("audi" "seat" "skoda" "volkswagen")
out_dir="carpaintr-front/public/brands"
mkdir -p "$out_dir"
tmp_dir="$(mktemp -d)"
trap 'rm -rf "$tmp_dir"' EXIT

for brand in "${brands[@]}"; do
    echo "Generating logo for $brand..."
    prompt="High resolution, precise and accurate official 2D flat logo emblem of the $brand car brand. Solid pure white background. Centered. Crisp edges, professional clean vector style."
    /Users/vedmedik/dev/offloadmq/oai/cli/oai image generate "$prompt" -o "$tmp_dir/$brand.png" -capability imggen.z_image_turbo \
        && cwebp -quiet -q 80 -resize 256 256 "$tmp_dir/$brand.png" -o "$out_dir/$brand.webp"
done

echo "Done."
