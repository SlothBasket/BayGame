extends SceneTree
var game
func _initialize(): call_deferred("run")
func run():
 game=load("res://scenes/main.tscn").instantiate();root.add_child(game)
 if not game.fish.startup_ready: print(game.fish.startup_error);quit(1);return
 game.hud.menu.hide();game.camera.follow=false;game.camera.geo=game.boat.geo.copy();game.camera.span=1000;game.camera.target_span=1000;game.fish_overlay.toggle()
 var pods:=0;var solitary:=0;var detached:=0;var quantity:=0
 for a in game.fish.ecology.forage:
  if a.get("temporary",false): detached+=1
  elif a.get("individual",false): solitary+=1
  else: pods+=1
  quantity+=int(a.quantity)
 print("INITIAL ",JSON.stringify({"pods":pods,"solitary":solitary,"detached":detached,"prey_quantity":quantity,"fish":game.fish.ids.size(),"predators":game.fish.ecology.predators.size()}))
 var meter=ClassDB.instantiate("BaySimulation")
 game.fish.diagnostics.detailed=true
 await create_timer(4).timeout
 var dense_zone:=0;var dense_count:=0
 for zone in game.fish.ecology.forage_zones:
  var count:int=game.fish.ecology.forage_zones[zone].size()
  if count>dense_count: dense_count=count;dense_zone=int(zone)
 var nodes:Array=game.fish.movement.nav.zone_nodes[dense_zone]
 if not nodes.is_empty():
  var at:Vector2=game.fish.movement.nav.point(int(nodes[0]))
  game.camera.geo.east=at.x;game.camera.geo.south=at.y;game.fish_overlay.cache_view()
 await create_timer(3).timeout
 var maximum:bool=OS.get_cmdline_user_args().has("--maximum")
 var sustain:bool=OS.get_cmdline_user_args().has("--sustain")
 var busy_zones:Array=game.fish.ecology.forage_zones.keys()
 busy_zones.sort_custom(func(a,b): return game.fish.ecology.forage_zones[a].size()>game.fish.ecology.forage_zones[b].size())
 for speed in ([1] if maximum else ([40] if sustain else [20,40,60,80])):
  game.fish.time_scale=speed
  if maximum: game.fish.native.unlimited=true
  await create_timer(2).timeout
  var start:=Time.get_ticks_usec();var last:=start;var frame_times:Array[float]=[];var initial:float=game.fish.completed_time();var debt:float=game.fish.time_debt
  var max_debt:float=debt
  var hunting_start: float=game.fish.native.stats.get("hunting_ms",0) if game.fish.native!=null else 0
  game.fish.diagnostics.begin_session()
  var move_at:=20.0;var move_index:=1
  while Time.get_ticks_usec()-start<(60000000 if sustain else 20000000):
   await process_frame
   if sustain and (Time.get_ticks_usec()-start)/1000000.0>=move_at and move_index<busy_zones.size():
    var anchors:Array=game.fish.movement.nav.zone_nodes[int(busy_zones[move_index])]
    if not anchors.is_empty():
     var point:Vector2=game.fish.movement.nav.point(int(anchors[0]))
     game.camera.geo.east=point.x;game.camera.geo.south=point.y;game.fish_overlay.cache_view()
    move_at+=20;move_index+=1
   max_debt=maxf(max_debt,game.fish.time_debt)
   var now:=Time.get_ticks_usec();frame_times.append((now-last)/1000.0);last=now
  var wall:float=(Time.get_ticks_usec()-start)/1000000.0;frame_times.sort()
  var result:Dictionary={"native":game.fish.native!=null,"maximum":maximum,"speed":speed,"fps":frame_times.size()/wall,"p50":frame_times[frame_times.size()/2],"p95":frame_times[int(frame_times.size()*.95)],"max":frame_times[-1],"achieved":(game.fish.completed_time()-initial)/wall,"debt_delta":game.fish.time_debt-debt,"max_backlog_seconds":max_debt,"max_lag_wall_seconds":max_debt/speed,"memory":meter.process_memory()}
  if game.fish.native!=null:
   result.worker=game.fish.native.stats
   result.hunting_ms_per_wall_second=(float(result.worker.get("hunting_ms",0))-hunting_start)/wall
  print("PROFILE ",JSON.stringify(result));print(game.fish.diagnostics.report(game.fish))
  if result.achieved<speed*.95 or result.debt_delta>2: break
 game.set_process(false);game.fish_overlay.enabled=false;game.fish.dispose();quit()
