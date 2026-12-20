// Siliguri Maps (Flutter). Same dataset and behaviour as the React app:
// category search, pulsing blue location dot, and turn-by-turn directions (OSRM).
//
// Android: add ACCESS_FINE_LOCATION / ACCESS_COARSE_LOCATION / INTERNET to AndroidManifest.xml.
// iOS: add NSLocationWhenInUseUsageDescription to Info.plist.
import 'dart:async';
import 'dart:convert';
import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter/services.dart' show rootBundle;
import 'package:flutter_map/flutter_map.dart';
import 'package:geolocator/geolocator.dart';
import 'package:http/http.dart' as http;
import 'package:latlong2/latlong.dart';

void main() => runApp(const SiliguriMapsApp());

const kBlue = Color(0xFF4285F4);
const kSiliguri = LatLng(26.7271, 88.3953);
const kTiles = 'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png';
const kOsrm = 'https://router.project-osrm.org/route/v1'; // demo server: host your own for production

class Place {
  Place(this.id, this.name, this.category, this.locality, this.pos, this.blurb);
  final String id, name, category, locality, blurb;
  final LatLng pos;
  factory Place.fromJson(Map<String, dynamic> j) => Place(j['id'], j['name'], j['category'], j['locality'],
      LatLng((j['lat'] as num).toDouble(), (j['lon'] as num).toDouble()), j['blurb']);
}

class Step {
  Step(this.text, this.distance);
  final String text;
  final double distance;
}

class SiliguriMapsApp extends StatelessWidget {
  const SiliguriMapsApp({super.key});
  @override
  Widget build(BuildContext context) => MaterialApp(
        title: 'Siliguri Maps',
        debugShowCheckedModeBanner: false,
        theme: ThemeData(useMaterial3: true, colorSchemeSeed: const Color(0xFF1A73E8)),
        darkTheme: ThemeData(useMaterial3: true, brightness: Brightness.dark, colorSchemeSeed: const Color(0xFF1A73E8)),
        home: const MapPage(),
      );
}

class MapPage extends StatefulWidget {
  const MapPage({super.key});
  @override
  State<MapPage> createState() => _MapPageState();
}

class _MapPageState extends State<MapPage> with SingleTickerProviderStateMixin {
  final _map = MapController();
  late final AnimationController _pulse = AnimationController(vsync: this, duration: const Duration(seconds: 2))..repeat();
  List<Place> _places = [];
  String _query = '';
  String? _category;
  Place? _selected;
  Position? _me;
  StreamSubscription<Position>? _sub;
  List<LatLng> _route = [];
  List<Step> _steps = [];
  String _routeSummary = '';
  String _mode = 'driving';
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
    _startLocation();
  }

  @override
  void dispose() {
    _sub?.cancel();
    _pulse.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    final raw = json.decode(await rootBundle.loadString('assets/places.json')) as Map<String, dynamic>;
    setState(() => _places = (raw['places'] as List).map((e) => Place.fromJson(e)).toList());
  }

  Future<void> _startLocation() async {
    var perm = await Geolocator.checkPermission();
    if (perm == LocationPermission.denied) perm = await Geolocator.requestPermission();
    if (perm == LocationPermission.denied || perm == LocationPermission.deniedForever) {
      setState(() => _error = 'Location permission is off. Enable it to see the blue dot.');
      return;
    }
    _sub = Geolocator.getPositionStream(
      locationSettings: const LocationSettings(accuracy: LocationAccuracy.best, distanceFilter: 2),
    ).listen((p) => setState(() => _me = p));
  }

  List<Place> get _visible {
    final q = _query.trim().toLowerCase();
    return _places.where((p) {
      if (_category != null && p.category != _category) return false;
      return q.isEmpty || '${p.name} ${p.locality} ${p.blurb}'.toLowerCase().contains(q);
    }).toList();
  }

  Future<void> _directions(Place to) async {
    if (_me == null) {
      setState(() => _error = 'Waiting for your location…');
      return;
    }
    final from = LatLng(_me!.latitude, _me!.longitude);
    final profile = _mode == 'driving' ? 'driving' : _mode == 'walking' ? 'foot' : 'bike';
    final url = Uri.parse('$kOsrm/$profile/${from.longitude},${from.latitude};${to.pos.longitude},${to.pos.latitude}'
        '?overview=full&geometries=geojson&steps=true');
    try {
      final res = await http.get(url).timeout(const Duration(seconds: 15));
      final data = json.decode(res.body) as Map<String, dynamic>;
      final r = (data['routes'] as List).first as Map<String, dynamic>;
      final coords = (r['geometry']['coordinates'] as List).map((c) => LatLng((c[1] as num).toDouble(), (c[0] as num).toDouble())).toList();
      final steps = <Step>[];
      for (final leg in r['legs'] as List) {
        for (final s in leg['steps'] as List) {
          final m = s['maneuver'] as Map<String, dynamic>;
          final name = (s['name'] as String).isEmpty ? '' : ' onto ${s['name']}';
          final mod = (m['modifier'] ?? '') as String;
          final type = m['type'] as String;
          final text = type == 'arrive' ? 'Arrive at ${to.name}' : type == 'depart' ? 'Head ${mod.isEmpty ? '' : '$mod '}${s['name']}' : 'Turn $mod$name';
          steps.add(Step(text.trim(), (s['distance'] as num).toDouble()));
        }
      }
      setState(() {
        _route = coords;
        _steps = steps;
        _error = null;
        _routeSummary = '${(r['duration'] / 60).round()} min · ${((r['distance'] as num) / 1000).toStringAsFixed(1)} km';
      });
      _map.fitCamera(CameraFit.coordinates(coordinates: coords, padding: const EdgeInsets.fromLTRB(40, 120, 40, 320)));
    } catch (e) {
      setState(() => _error = 'Could not get directions. Check your connection.');
    }
  }

  @override
  Widget build(BuildContext context) {
    final dark = Theme.of(context).brightness == Brightness.dark;
    return Scaffold(
      body: Stack(children: [
        FlutterMap(
          mapController: _map,
          options: MapOptions(initialCenter: kSiliguri, initialZoom: 13, onTap: (_, __) => setState(() => _selected = null)),
          children: [
            TileLayer(
              urlTemplate: dark ? 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png' : kTiles,
              subdomains: const ['a', 'b', 'c', 'd'],
              userAgentPackageName: 'in.siliguri.maps',
            ),
            if (_route.isNotEmpty) PolylineLayer(polylines: [Polyline(points: _route, strokeWidth: 7, color: kBlue, borderStrokeWidth: 2, borderColor: Colors.white)]),
            MarkerLayer(markers: [
              for (final p in _visible)
                Marker(
                  point: p.pos, width: 36, height: 44,
                  child: GestureDetector(
                    onTap: () => setState(() => _selected = p),
                    child: Icon(Icons.location_on, size: 40, color: p == _selected ? Colors.red : const Color(0xFFD93025)),
                  ),
                ),
            ]),
            if (_me != null) CircleLayer(circles: [CircleMarker(point: LatLng(_me!.latitude, _me!.longitude), radius: _me!.accuracy, useRadiusInMeter: true, color: kBlue.withOpacity(.13), borderColor: kBlue.withOpacity(.35), borderStrokeWidth: 1)]),
            if (_me != null)
              MarkerLayer(markers: [
                Marker(
                  point: LatLng(_me!.latitude, _me!.longitude), width: 80, height: 80,
                  child: AnimatedBuilder(
                    animation: _pulse,
                    builder: (_, __) => CustomPaint(painter: _BlueDotPainter(_pulse.value, _me!.heading, _me!.speed > .8)),
                  ),
                ),
              ]),
          ],
        ),
        SafeArea(
          child: Padding(
            padding: const EdgeInsets.all(12),
            child: Column(children: [
              Material(
                elevation: 3, borderRadius: BorderRadius.circular(28),
                child: TextField(
                  onChanged: (v) => setState(() => _query = v),
                  decoration: const InputDecoration(prefixIcon: Icon(Icons.search), hintText: 'Search Siliguri', border: InputBorder.none, contentPadding: EdgeInsets.symmetric(vertical: 14)),
                ),
              ),
              const SizedBox(height: 8),
              SizedBox(
                height: 38,
                child: ListView(scrollDirection: Axis.horizontal, children: [
                  for (final c in const ['restaurant', 'cafe', 'street', 'park', 'mall', 'market', 'temple', 'hotel', 'hospital', 'transit'])
                    Padding(
                      padding: const EdgeInsets.only(right: 8),
                      child: FilterChip(label: Text(c[0].toUpperCase() + c.substring(1)), selected: _category == c, onSelected: (s) => setState(() => _category = s ? c : null)),
                    ),
                ]),
              ),
              if (_error != null) Padding(padding: const EdgeInsets.only(top: 8), child: Material(color: Colors.black87, borderRadius: BorderRadius.circular(12), child: Padding(padding: const EdgeInsets.all(12), child: Text(_error!, style: const TextStyle(color: Colors.white))))),
            ]),
          ),
        ),
        if (_selected != null) _sheet(_selected!),
      ]),
      floatingActionButton: FloatingActionButton(
        onPressed: () { if (_me != null) _map.move(LatLng(_me!.latitude, _me!.longitude), 16); else _startLocation(); },
        child: const Icon(Icons.my_location),
      ),
    );
  }

  Widget _sheet(Place p) => DraggableScrollableSheet(
        initialChildSize: .32, minChildSize: .18, maxChildSize: .85,
        builder: (context, controller) => Material(
          elevation: 8, borderRadius: const BorderRadius.vertical(top: Radius.circular(24)),
          child: ListView(controller: controller, padding: const EdgeInsets.all(20), children: [
            Text(p.name, style: Theme.of(context).textTheme.headlineSmall),
            Text('${p.category} · ${p.locality}', style: TextStyle(color: Theme.of(context).hintColor)),
            const SizedBox(height: 8),
            Text(p.blurb),
            const SizedBox(height: 12),
            SegmentedButton<String>(
              segments: const [
                ButtonSegment(value: 'driving', icon: Icon(Icons.directions_car), label: Text('Drive')),
                ButtonSegment(value: 'walking', icon: Icon(Icons.directions_walk), label: Text('Walk')),
                ButtonSegment(value: 'cycling', icon: Icon(Icons.directions_bike), label: Text('Cycle')),
              ],
              selected: {_mode},
              onSelectionChanged: (s) { setState(() => _mode = s.first); _directions(p); },
            ),
            const SizedBox(height: 12),
            FilledButton.icon(onPressed: () => _directions(p), icon: const Icon(Icons.directions), label: const Text('Directions')),
            if (_steps.isNotEmpty) ...[
              const SizedBox(height: 16),
              Text(_routeSummary, style: Theme.of(context).textTheme.titleLarge),
              for (final s in _steps)
                ListTile(dense: true, leading: const Icon(Icons.turn_right), title: Text(s.text), subtitle: Text(s.distance < 1000 ? '${s.distance.round()} m' : '${(s.distance / 1000).toStringAsFixed(1)} km')),
            ],
          ]),
        ),
      );
}

/// Google-style blue dot: white ring, breathing core, expanding pulse and a heading cone.
class _BlueDotPainter extends CustomPainter {
  _BlueDotPainter(this.t, this.heading, this.moving);
  final double t;
  final double heading;
  final bool moving;

  @override
  void paint(Canvas canvas, Size size) {
    final c = size.center(Offset.zero);
    for (final phase in [0.0, 0.5]) {
      final k = (t + phase) % 1.0;
      canvas.drawCircle(c, 11 + 29 * k, Paint()..color = kBlue.withOpacity(.45 * (1 - k)));
    }
    if (moving && !heading.isNaN && heading >= 0) {
      canvas.save();
      canvas.translate(c.dx, c.dy);
      canvas.rotate(heading * math.pi / 180);
      final path = Path()..moveTo(0, 0)..lineTo(-14, -36)..quadraticBezierTo(0, -42, 14, -36)..close();
      canvas.drawPath(path, Paint()..shader = const LinearGradient(begin: Alignment.center, end: Alignment.topCenter, colors: [Color(0x884285F4), Color(0x004285F4)]).createShader(Rect.fromCircle(center: Offset.zero, radius: 40)));
      canvas.restore();
    }
    canvas.drawCircle(c, 12 + 1.2 * math.sin(t * 2 * math.pi), Paint()..color = Colors.white..maskFilter = const MaskFilter.blur(BlurStyle.normal, 1.5));
    canvas.drawCircle(c, 9 + 1.2 * math.sin(t * 2 * math.pi), Paint()..color = kBlue);
  }

  @override
  bool shouldRepaint(covariant _BlueDotPainter old) => old.t != t || old.heading != heading;
}
