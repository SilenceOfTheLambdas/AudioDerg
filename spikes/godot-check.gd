# S5: load each imported file and check that Godot can produce samples from it.
extends SceneTree

func _init() -> void:
	var names := DirAccess.get_files_at("res://")
	for n in names:
		if not (n.get_extension() in ["wav", "ogg", "flac"]):
			continue
		var s: AudioStream = load("res://" + n) if ResourceLoader.exists("res://" + n) else null
		if s == null:
			print("%s: NOT IMPORTED" % n)
			continue
		var line := "%s: %s %.3f s" % [n, s.get_class(), s.get_length()]
		if s is AudioStreamWAV:
			line += " rate=%d stereo=%s format=%d loop_mode=%d begin=%d end=%d" % [
				s.mix_rate, s.stereo, s.format, s.loop_mode, s.loop_begin, s.loop_end]
		var pb := s.instantiate_playback()
		pb.start()
		var peak := 0.0
		for frame in pb.mix_audio(1.0, 4096):
			peak = maxf(peak, absf(frame.x))
		print(line + " peak=%.3f" % peak)
	quit()
