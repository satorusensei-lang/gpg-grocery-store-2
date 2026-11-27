const fs = require('fs');
let html = fs.readFileSync('fruits.html', 'utf8');

html = html.replace(/<div class="product-card">([\s\S]*?)<div class="product-img">([\s\S]*?)<img src="(.*?)" alt="(.*?)">([\s\S]*?)<h3>(.*?)<\/h3>([\s\S]*?)<div class="product-price">₹(\d+) \/ (.*?)<\/div>([\s\S]*?)<button class="btn-add" onclick="alert\('Added to cart!'\)">Add to Cart<\/button>/g, (match, p1, p2, src, alt, p5, name, p7, price, unit, p9) => {
    return `<div class="product-card">${p1}<div class="product-img">${p2}<img src="${src}" alt="${alt}">${p5}<h3>${name}</h3>${p7}<div class="product-price">₹${price} / ${unit}</div>${p9}<button class="btn-add" onclick="addToCart('${name}', ${price}, '${src}')">Add to Cart</button>`;
});

fs.writeFileSync('fruits.html', html);
console.log('fruits.html updated successfully');
