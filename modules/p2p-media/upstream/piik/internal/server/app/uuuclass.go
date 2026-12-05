package app
import("errors";"github.com/TNTcraftHIM/Piik/internal/server/signal")
// ModuleControl exposes the existing signaling owner to the in-process NDJSON adapter only.
func(s *Server)ModuleControl()(*signal.Server,error){current:=s.signaling.Load();if current==nil{return nil,errors.New("media authority is not running")};return current,nil}
