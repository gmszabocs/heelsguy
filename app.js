(() => {
  'use strict';
  const data = window.HEELSGUY;
  const $ = id => document.getElementById(id);
  const fallbackImage = 'assets/heelsguy.jpg';
  const countryName = code => data.countries.find(c => c.code === code)?.name || code;
  const total = data.cities.reduce((n, c) => n + c.artworks.length, 0);
  $('art-total').textContent = total;
  $('city-total').textContent = data.cities.length;
  $('country-total').textContent = new Set(data.cities.map(c => c.country)).size;
  document.querySelector('.section-heading>p').textContent = `${total} artworks. And counting.`;

  let filter = 'All', currentCity = null, artIndex = 0, mediaIndex = 0;
  let clusterSelection = [], mapReady = false, projection, zoom, svg, layers, markerLayer;
  let width, height, transform = {x: 0, y: 0, k: 1}, lastWidth = 0, lastHeight = 0, mode = 'europe'; // ALAPNÉZET: Európa (World gombbal továbbra is váltható).
  let mediaKey = '', artworkCityKey = '';
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const create = (tag, cls, text) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  function count(cities) { return cities.reduce((sum, city) => sum + city.artworks.length, 0); }
  function showDialog(id) { $(id).showModal(); document.body.classList.add('modal-open'); }

  document.querySelectorAll('dialog').forEach(dialog => {
    dialog.addEventListener('close', () => {
      if (!document.querySelector('dialog[open]')) document.body.classList.remove('modal-open');
      if (dialog.id === 'art-dialog') {
        history.replaceState(null, '', location.pathname + location.search);
        $('toast').hidden = true;
      }
    });
    dialog.addEventListener('click', event => {
      if (event.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();
    });
  });
  document.querySelectorAll('[data-close]').forEach(button => button.onclick = () => button.closest('dialog').close());
  $('art-close').onclick = () => $('art-dialog').close();

  function socialLinks(container, links) {
    container.replaceChildren();
    const valid = links.filter(link => {
      try { return ['https:', 'http:'].includes(new URL(link.url).protocol); } catch { return false; }
    });
    for (const link of valid) {
      const anchor = create('a', '', link.label);
      anchor.href = link.url;
      anchor.target = '_blank';
      anchor.rel = 'noopener noreferrer';
      container.append(anchor);
    }
  }
  socialLinks($('about-socials'), data.socials);
  ['character-open', 'footer-about'].forEach(id => $(id).onclick = () => showDialog('about-dialog'));

  function cityButton(city) {
    const button = create('button', 'city-card');
    const noun = city.artworks.length === 1 ? 'artwork' : 'artworks';
    button.setAttribute('aria-label', `${city.name}, ${countryName(city.country)}, ${city.artworks.length} ${noun}`);
    button.append(create('span', 'city-code', city.country), create('span', 'city-name', city.name));
    const amount = create('span', 'city-count');
    amount.append(create('b', '', city.artworks.length), document.createTextNode(' ' + noun));
    button.append(amount, create('span', 'city-arrow', '↗'));
    button.onclick = () => {
      if ($('cluster-dialog').open) $('cluster-dialog').close();
      openArt(city);
    };
    return button;
  }
  function shownCities() { return data.cities.filter(city => filter === 'All' || city.country === filter); }
  function renderCities() {
    $('city-grid').replaceChildren(...shownCities().map(cityButton));
    if (!$('country-filters').childElementCount) {
      for (const country of [{code: 'All', name: 'All cities'}, ...data.countries]) {
        const button = create('button', '', country.name);
        button.dataset.country = country.code;
        const amount = country.code === 'All' ? total : count(data.cities.filter(city => city.country === country.code));
        button.append(create('small', '', amount));
        button.onclick = () => {
          filter = country.code;
          renderCities();
          if (mapReady) filter === 'All' ? setView('world') : focusCities(shownCities());
        };
        $('country-filters').append(button);
      }
    }
    for (const button of $('country-filters').children) {
      const active = button.dataset.country === filter;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', String(active));
    }
    if (mapReady) renderMarkers();
  }
  renderCities();
  $('open-cities').onclick = () => $('cities').scrollIntoView({behavior: reduceMotion ? 'auto' : 'smooth'});

  function artworkMedia(artwork) {
    return artwork.media?.length ? artwork.media : [{src: artwork.image, alt: artwork.alt, kind: artwork.preview ? 'artwork' : 'photo', label: artwork.preview ? 'Artwork' : 'Photo'}];
  }
  function writeArtworkHash() {
    const art = currentCity.artworks[artIndex];
    const imagePart = mediaIndex > 0 ? `&image=${mediaIndex + 1}` : '';
    history.replaceState(null, '', `${location.pathname}${location.search}#city=${encodeURIComponent(currentCity.id)}&art=${encodeURIComponent(art.id)}${imagePart}`);
  }
  function openArt(city, index = 0, image = 0) {
    if (!city.artworks.length) return;
    currentCity = city;
    artIndex = Math.max(0, Math.min(index, city.artworks.length - 1));
    mediaIndex = image;
    updateArtwork(false);
    if (!$('art-dialog').open) showDialog('art-dialog');
  }
  function renderMedia() {
    const art = currentCity.artworks[artIndex];
    const media = artworkMedia(art);
    mediaIndex = Math.max(0, Math.min(mediaIndex, media.length - 1));
    const item = media[mediaIndex];
    const img = $('art-image');
    if (img.getAttribute('src') !== item.src) img.src = item.src;
    img.alt = item.alt || `${currentCity.name} — ${art.title || art.id}`;
    img.classList.toggle('photo', item.kind !== 'artwork');
    $('photo-label').textContent = `${item.kind === 'artwork' ? 'Original artwork' : 'Location photo'} · ${mediaIndex + 1} / ${media.length}`;
    $('art-note').textContent = art.preview ? `Original character shown as a preview. The location photo in ${currentCity.name} is coming soon.` : (art.description || '');
    $('art-note').hidden = !$('art-note').textContent;
    for (const button of $('media-thumbnails').children) {
      const active = Number(button.dataset.mediaIndex) === mediaIndex;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', String(active));
    }
  }
  function setMedia(index) {
    const length = artworkMedia(currentCity.artworks[artIndex]).length;
    mediaIndex = (index + length) % length;
    renderMedia();
    writeArtworkHash();
  }
  function updateArtwork(resetMedia = true) {
    const city = currentCity, art = city.artworks[artIndex];
    if (resetMedia) mediaIndex = 0;
    $('art-id').textContent = art.title || art.id;
    $('art-country').textContent = countryName(city.country);
    $('art-city').textContent = city.name;
    $('art-caption').textContent = art.caption || 'Small heels. Big world.';
    $('art-position').textContent = `Artwork ${String(artIndex + 1).padStart(2, '0')} / ${String(city.artworks.length).padStart(2, '0')}`;
    socialLinks($('art-socials'), art.socials?.length ? art.socials : data.socials);
    $('previous-art').disabled = $('next-art').disabled = city.artworks.length === 1;

    if (mediaKey !== art.id) {
      mediaKey = art.id;
      $('media-thumbnails').replaceChildren(...artworkMedia(art).map((item, index) => {
        const button = create('button', 'media-thumb');
        button.dataset.mediaIndex = index;
        button.setAttribute('aria-label', `${item.label || 'Image'} ${index + 1} of ${artworkMedia(art).length} — ${art.title || art.id}`);
        const thumbnail = create('img');
        thumbnail.src = item.src;
        thumbnail.alt = '';
        thumbnail.loading = 'lazy';
        thumbnail.onerror = () => { thumbnail.onerror = null; thumbnail.src = fallbackImage; };
        button.append(thumbnail, create('span', '', item.label || 'Image'));
        button.onclick = () => setMedia(index);
        return button;
      }));
    }
    if (artworkCityKey !== city.id) {
      artworkCityKey = city.id;
      $('art-dots').replaceChildren(...city.artworks.map((item, index) => {
        const button = create('button', '', item.number ?? String(index + 1).padStart(2, '0'));
        button.dataset.artIndex = index;
        button.setAttribute('aria-label', `View artwork ${item.title || item.id}`);
        button.onclick = () => { artIndex = index; updateArtwork(); };
        return button;
      }));
    }
    $('art-picker-label').textContent = `Artworks in ${city.name}`;
    for (const button of $('art-dots').children) {
      const active = Number(button.dataset.artIndex) === artIndex;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', String(active));
    }
    renderMedia();
    writeArtworkHash();
  }
  function moveArt(delta) {
    if (!currentCity) return;
    artIndex = (artIndex + delta + currentCity.artworks.length) % currentCity.artworks.length;
    updateArtwork();
  }
  $('previous-art').onclick = () => moveArt(-1);
  $('next-art').onclick = () => moveArt(1);
  $('art-dialog').addEventListener('keydown', event => {
    if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    const delta = event.key === 'ArrowRight' ? 1 : -1;
    const artworkControl = event.target.closest('#art-dots, #previous-art, #next-art');
    if (event.shiftKey || artworkControl) moveArt(delta);
    else setMedia(mediaIndex + delta);
  });
  let touchStart = null;
  $('art-image').addEventListener('pointerdown', event => {
    if (event.pointerType === 'touch') touchStart = {x: event.clientX, y: event.clientY};
  });
  $('art-image').addEventListener('pointercancel', () => { touchStart = null; });
  $('art-image').addEventListener('pointerup', event => {
    if (!touchStart) return;
    const dx = event.clientX - touchStart.x, dy = event.clientY - touchStart.y;
    touchStart = null;
    if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.3) setMedia(mediaIndex + (dx < 0 ? 1 : -1));
  });
  $('art-image').addEventListener('error', () => {
    const img = $('art-image');
    if (img.src === new URL(fallbackImage, location.href).href) return;
    img.src = fallbackImage;
    $('photo-label').textContent = 'Image unavailable';
    $('art-note').hidden = false;
    $('art-note').textContent = 'This image could not be loaded. The original character is shown instead.';
  });

  let toastTimer;
  function toast(message) {
    $('toast').textContent = message;
    $('toast').hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { $('toast').hidden = true; }, 3000);
  }
  $('copy-link').onclick = async () => {
    try { await navigator.clipboard.writeText(location.href); toast('Artwork link copied.'); }
    catch { toast('Copy the artwork link from your address bar.'); }
  };

  function openCluster(cities){clusterSelection=cities;$('cluster-title').textContent=`${cities.length} cities. ${count(cities)} artworks.`;$('cluster-cities').replaceChildren(...cities.map(cityButton));showDialog('cluster-dialog')}$('zoom-cluster').onclick=()=>{$('cluster-dialog').close();focusCities(clusterSelection)};
function applyZoom(t,animate=true){svg.interrupt();if(!animate||reduceMotion)svg.call(zoom.transform,t);else svg.transition().duration(650).call(zoom.transform,t)}
function selectedMode(value){mode=value;['world','europe'].forEach(v=>{$('view-'+v).classList.toggle('selected',v===value);$('view-'+v).setAttribute('aria-pressed',String(v===value))})}
function setView(value){if(!mapReady)return;selectedMode(value);if(value==='world')applyZoom(d3.zoomIdentity);else focusCities(data.cities)}
function focusCities(cities,animate=true){if(!mapReady||!cities.length)return;selectedMode('europe');const pts=cities.map(c=>projection(c.coordinates)),xs=pts.map(p=>p[0]),ys=pts.map(p=>p[1]),minX=Math.min(...xs),maxX=Math.max(...xs),minY=Math.min(...ys),maxY=Math.max(...ys);const k=Math.min(64,Math.max(2,Math.min((width-140)/Math.max(maxX-minX,1),(height-120)/Math.max(maxY-minY,1))));applyZoom(d3.zoomIdentity.translate(width/2-k*(minX+maxX)/2,height/2-k*(minY+maxY)/2).scale(k),animate)}
['world','europe'].forEach(v=>$('view-'+v).onclick=()=>setView(v));$('zoom-reset').onclick=()=>{filter='All';renderCities();setView('world')};$('zoom-in').onclick=()=>mapReady&&svg.transition().duration(reduceMotion?0:250).call(zoom.scaleBy,1.8);$('zoom-out').onclick=()=>mapReady&&svg.transition().duration(reduceMotion?0:250).call(zoom.scaleBy,1/1.8);
function renderMarkers(){const points=shownCities().map(c=>{const p=projection(c.coordinates);return{city:c,x:p[0]*transform.k+transform.x,y:p[1]*transform.k+transform.y}});const groups=[];for(const p of points){let group=groups.find(g=>g.some(n=>Math.hypot(n.x-p.x,n.y-p.y)<47));if(group)group.push(p);else groups.push([p])}let merged=true;while(merged){merged=false;outer:for(let i=0;i<groups.length;i++)for(let j=i+1;j<groups.length;j++)if(groups[i].some(a=>groups[j].some(b=>Math.hypot(a.x-b.x,a.y-b.y)<47))){groups[i].push(...groups[j]);groups.splice(j,1);merged=true;break outer}}
markerLayer.selectAll('*').remove();groups.forEach(group=>{const cities=group.map(p=>p.city),x=d3.mean(group,p=>p.x),y=d3.mean(group,p=>p.y);if(x< -25||x>width+25||y< -25||y>height+25)return;const label=cities.length===1?`${cities[0].name}: ${count(cities)} artworks`:`${cities.length} cities: ${count(cities)} artworks. Choose a city.`;const marker=markerLayer.append('g').attr('class','marker').attr('transform',`translate(${x},${y})`).attr('tabindex',0).attr('role','button').attr('aria-label',label);marker.append('circle').attr('class','halo').attr('r',24);marker.append('circle').attr('class','pin').attr('r',15);marker.append('text').text(count(cities));marker.append('title').text(label);if(cities.length>1)marker.append('text').attr('class','city-label').attr('y',31).text(cities.length+' cities');else if(transform.k>2)marker.append('text').attr('class','city-label').attr('y',-24).text(cities[0].name);const select=()=>cities.length===1?openArt(cities[0]):openCluster(cities);marker.on('click',e=>{e.stopPropagation();select()}).on('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();select()}})})}
async function initializeMap(){try{if(!window.d3||!window.topojson)throw Error('Map scripts unavailable');const response=await fetch('assets/world.json');if(!response.ok)throw Error('Map data unavailable');const world=await response.json();const countries=topojson.feature(world,world.objects.countries);const activeNames=new Set(data.countries.map(c=>c.name));svg=d3.select('#world-map');layers=svg.append('g');const grat=layers.append('path').attr('class','graticule');const paths=layers.selectAll('.land').data(countries.features).join('path').attr('class',d=>'land'+(activeNames.has(d.properties.name)?' country-active':''));markerLayer=svg.append('g').attr('aria-label','City markers');zoom=d3.zoom().scaleExtent([1,64]).filter(e=>!e.target.closest('.marker')&&(!e.ctrlKey||e.type==='wheel')&&!e.button).on('zoom',e=>{transform=e.transform;layers.attr('transform',transform);renderMarkers()});svg.call(zoom).on('dblclick.zoom',null);mapReady=true;
function resize(){const r=$('map').getBoundingClientRect();if(Math.abs(lastWidth-r.width)<1&&Math.abs(lastHeight-r.height)<1)return;lastWidth=width=r.width;lastHeight=height=r.height;svg.attr('viewBox',`0 0 ${width} ${height}`);projection=d3.geoNaturalEarth1().fitExtent([[18,24],[width-18,height-24]],{type:'Sphere'});const path=d3.geoPath(projection);paths.attr('d',path);grat.attr('d',path(d3.geoGraticule10()));zoom.extent([[0,0],[width,height]]);svg.call(zoom.transform,d3.zoomIdentity);if(mode==='europe')focusCities(shownCities(),false);else selectedMode('world')}
new ResizeObserver(resize).observe($('map'));resize();$('map-message').hidden=true;
}catch(error){$('map-message').textContent='The map couldn’t load. Explore all cities below.';document.querySelectorAll('.zoom-controls button,.map-switch button').forEach(b=>b.disabled=true);console.error(error)}}initializeMap();


  function openHash() {
    const params = new URLSearchParams(location.hash.slice(1));
    const cityId = params.get('city'), artId = params.get('art');
    const city = data.cities.find(item => item.id === cityId || item.aliases?.includes(cityId));
    if (!city) return;
    const index = Math.max(0, city.artworks.findIndex(item => item.id === artId || item.aliases?.includes(artId)));
    const image = Math.max(0, (Number.parseInt(params.get('image'), 10) || 1) - 1);
    openArt(city, index, image);
  }
  openHash();
  window.addEventListener('hashchange', openHash);
})();
